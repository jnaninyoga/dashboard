"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";

import { requireUser } from "@/lib/auth/require-user";
import { HEALTH_TEMPLATE } from "@/lib/config/health";
import { priceAfterDiscount, saleRow } from "@/lib/domain/clients/membership-sale";
import { logServerError } from "@/lib/errors/server";
import { Gender, type NewHealthLog } from "@/lib/types";
import { studioDateString } from "@/lib/utils/time";
import { clientSchema, PAYMENT_METHODS, type PaymentMethod } from "@/lib/validators";
import { type ConsentChange, consentChangeSchema, recordConsent } from "@/lib/whatsapp/consent";
import { db } from "@/services/database";
import {
	clients,
	clientWallets,
	discounts,
	healthLogs,
	products,
} from "@/services/database/schema";
import {
	syncClientToGoogleContacts,
	updateClientInGoogleContacts,
} from "@/services/google";
import { getValidAccessToken, googleErrorMessage, needsReauth } from "@/services/google";

import { and, eq, isNull } from "drizzle-orm";

// Helper to handle empty strings/nulls as null for Zod/DB
const getString = (formData: FormData, key: string) => {
	const val = formData.get(key);
	return val && typeof val === "string" && val.trim().length > 0
		? val.trim()
		: null;
};

/**
 * What the form's WhatsApp switch asks for, or null when she didn't touch it:
 * saving another detail must not re-date an agreement or undo a Stop.
 */
function whatsappChange(formData: FormData): ConsentChange | null {
	const answer = formData.get("whatsappOk");
	if (answer === "no") return { agreed: false, stopped: false };
	if (answer !== "yes") return null;
	const parsed = consentChangeSchema.safeParse({ agreed: true, how: formData.get("whatsappOkHow") });
	return parsed.success ? parsed.data : { agreed: true, how: "in_person" };
}

export async function createClientAction(
	_prevState: unknown,
	formData: FormData,
) {
	const user = await requireUser();

	let accessToken: string;
	try {
		accessToken = await getValidAccessToken(user.id);
	} catch (error) {
		// Only an expired connection means signing in again; an outage just
		// means trying again, with what she typed still in the form.
		if (needsReauth(error)) redirect("/login?reason=google");
		console.error("Token retrieval failed:", error);
		return { error: googleErrorMessage(error, "Google Contacts") };
	}

	const intakeDataRaw: Record<string, string> = {};
	HEALTH_TEMPLATE.forEach((section) => {
		section.fields.forEach((field) => {
			const value = formData.get(field.key);
			if (typeof value === "string" && value.trim() !== "") {
				intakeDataRaw[field.key] = value.trim();
			}
		});
	});

	const rawData = {
		fullName: getString(formData, "fullName"),
		phone: getString(formData, "phone"),
		email: getString(formData, "email"),
		address: getString(formData, "address"),
		profession: getString(formData, "profession"),
		birthDate: getString(formData, "birthDate"),
		discountId: getString(formData, "discountId"),
		gender: getString(formData, "gender"),
		referralSource: getString(formData, "referralSource"),
		consultationReason: getString(formData, "consultationReason"),
		intakeData: intakeDataRaw,
		healthLogs: formData.get("healthLogs")
			? JSON.parse(formData.get("healthLogs") as string)
			: [],
	};

	const parsed = clientSchema.safeParse(rawData);

	if (!parsed.success) {
		return { error: "Validation failed", issues: parsed.error.format() };
	}

	const {
		fullName,
		phone,
		email,
		address,
		profession,
		birthDate,
		discountId,
		gender,
		referralSource,
		consultationReason,
		intakeData,
	} = parsed.data;

	const initialProductId = formData.get("initialProductId") as string | null;
	// How she was paid for the first membership (cash unless she said otherwise).
	const paidBy = formData.get("initialPaymentMethod");
	const initialPaymentMethod = (PAYMENT_METHODS as readonly string[]).includes(String(paidBy))
		? (paidBy as PaymentMethod)
		: "cash";

	try {
		let clientWithId: { id: string }[] = [];
		let stillStopped = false;

		await db.transaction(async (tx) => {
			let discountName = "No discount";

			if (discountId) {
				const discountRow = await tx.query.discounts.findFirst({
					where: eq(discounts.id, discountId as string),
					columns: { name: true },
				});
				if (discountRow) {
					discountName = discountRow.name;
				}
			}

			const { resourceName, photoUrl } = await syncClientToGoogleContacts(
				accessToken,
				{
					fullName,
					phone,
					email: email || null,
					address: address || null,
					profession: profession || null,
					birthDate,
					discount: discountName,
					gender: gender,
					referralSource: referralSource || null,
					consultationReason: consultationReason || null,
					intakeData: intakeData || {},
				},
			);

			clientWithId = await tx
				.insert(clients)
				.values({
					fullName,
					phone,
					email: email || null,
					address: address || null,
					profession: profession || null,
					birthDate,
					discountId: discountId,
					gender: gender || Gender.MALE,
					referralSource: referralSource ?? null,
					consultationReason: consultationReason || null,
					intakeData: intakeData || {},
					googleContactResourceName: resourceName || null,
					photoUrl: photoUrl || null,
				})
				.returning({ id: clients.id });

			const newClientId = clientWithId[0].id;

			const agreement = whatsappChange(formData);
			if (agreement) stillStopped = (await recordConsent(phone, agreement, { executor: tx })) === "stopped";

			const logsToInsert: NewHealthLog[] = [];
			const nowStr = studioDateString();

			if (parsed.data.healthLogs && parsed.data.healthLogs.length > 0) {
				parsed.data.healthLogs.forEach((log) => {
					logsToInsert.push({
						clientId: newClientId,
						category: log.category,
						severity: log.severity,
						condition: log.condition,
						treatment: log.treatment || null,
						isAlert: log.isAlert,
						startDate: log.startDate || nowStr,
					});
				});
			}

			if (logsToInsert.length > 0) {
				await tx.insert(healthLogs).values(logsToInsert);
			}

			// Her first membership is a sale like any other: with her
			// discount (it used to be charged at the full price), and paid.
			if (initialProductId) {
				const product = await tx.query.products.findFirst({
					where: and(eq(products.id, initialProductId), eq(products.kind, "membership")),
				});
				const discount = discountId
					? await tx.query.discounts.findFirst({ where: eq(discounts.id, discountId as string) })
					: null;

				if (product && !product.isArchived) {
					await tx.insert(clientWallets).values(
						saleRow({
							clientId: newClientId,
							membership: product,
							discount: discount ?? null,
							price: priceAfterDiscount(product.price, discount ?? null).price,
							soldOn: studioDateString(),
							soldAt: new Date(),
							paymentMethod: initialPaymentMethod,
						}),
					);
				}
			}
		});

		revalidatePath("/clients");
		return { success: true, id: clientWithId[0]?.id, stillStopped };
	} catch (err: unknown) {
		// The raw message (database or Google) means nothing to the operator;
		// the code ties her report to the logged cause.
		return {
			error: "Couldn't create this client",
			ref: logServerError("Error creating client", err),
		};
	}
}

export async function updateClientAction(
	id: string,
	_prevState: unknown,
	formData: FormData,
) {
	const user = await requireUser();

	const intakeDataRaw: Record<string, string> = {};
	HEALTH_TEMPLATE.forEach((section) => {
		section.fields.forEach((field) => {
			const value = formData.get(field.key);
			if (typeof value === "string" && value.trim() !== "") {
				intakeDataRaw[field.key] = value.trim();
			}
		});
	});

	const rawData = {
		fullName: getString(formData, "fullName"),
		phone: getString(formData, "phone"),
		email: getString(formData, "email"),
		address: getString(formData, "address"),
		profession: getString(formData, "profession"),
		birthDate: getString(formData, "birthDate"),
		discountId: getString(formData, "discountId"),
		gender: getString(formData, "gender"),
		referralSource: getString(formData, "referralSource"),
		consultationReason: getString(formData, "consultationReason"),
		intakeData: intakeDataRaw,
		healthLogs: formData.get("healthLogs")
			? JSON.parse(formData.get("healthLogs") as string)
			: [],
	};

	const parsed = clientSchema.safeParse(rawData);

	if (!parsed.success) {
		return { error: "Validation failed", issues: parsed.error.format() };
	}

	const { healthLogs: submittedLogs } = parsed.data;

	try {
		let stillStopped = false;
		await db.transaction(async (tx) => {
			const {
				healthLogs: _healthLogs,
				...clientUpdateData
			} = parsed.data;

			await tx
				.update(clients)
				.set({
					...clientUpdateData,
					discountId: parsed.data.discountId,
					gender: parsed.data.gender,
					intakeData: parsed.data.intakeData || {},
				})
				.where(eq(clients.id, id));

			const agreement = whatsappChange(formData);
			if (agreement) stillStopped = (await recordConsent(parsed.data.phone, agreement, { executor: tx })) === "stopped";

			const existingLogs = await tx.query.healthLogs.findMany({
				where: eq(healthLogs.clientId, id),
			});

			const nowStr = studioDateString();

			if (submittedLogs && submittedLogs.length > 0) {
				const submittedConditions = new Set(
					submittedLogs.map((l) => l.condition.trim().toLowerCase()),
				);

				for (const log of submittedLogs) {
					const match = existingLogs.find(
						(ex) =>
							ex.condition.trim().toLowerCase() ===
								log.condition.trim().toLowerCase() && !ex.endDate,
					);

					if (match) {
						if (
							match.severity !== log.severity ||
							match.isAlert !== log.isAlert ||
							match.treatment !== (log.treatment || null)
						) {
							await tx
								.update(healthLogs)
								.set({
									severity: log.severity,
									isAlert: log.isAlert,
									treatment: log.treatment || null,
								})
								.where(eq(healthLogs.id, match.id));
						}
					} else {
						await tx.insert(healthLogs).values({
							clientId: id,
							category: log.category,
							condition: log.condition,
							severity: log.severity,
							treatment: log.treatment || null,
							isAlert: log.isAlert,
							startDate: log.startDate || nowStr,
						});
					}
				}

				for (const ex of existingLogs) {
					if (
						!ex.endDate &&
						!submittedConditions.has(ex.condition.trim().toLowerCase())
					) {
						await tx
							.update(healthLogs)
							.set({ endDate: nowStr, isAlert: false })
							.where(eq(healthLogs.id, ex.id));
					}
				}
			} else {
				if (submittedLogs) {
					await tx
						.update(healthLogs)
						.set({ endDate: nowStr, isAlert: false })
						.where(
							and(eq(healthLogs.clientId, id), isNull(healthLogs.endDate)),
						);
				}
			}
		});

		const existingClient = await db.query.clients.findFirst({
			where: eq(clients.id, id),
		});

		if (existingClient?.googleContactResourceName) {
			let accessToken: string;
			try {
				accessToken = await getValidAccessToken(user.id);

				let discountName = "No discount";
				if (parsed.data.discountId) {
					const discountRow = await db.query.discounts.findFirst({
						where: eq(discounts.id, parsed.data.discountId as string),
						columns: { name: true },
					});
					if (discountRow) {
						discountName = discountRow.name;
					}
				}

				const photoUrl = await updateClientInGoogleContacts(
					accessToken,
					existingClient.googleContactResourceName,
					{
						fullName: parsed.data.fullName,
						phone: parsed.data.phone,
						email: parsed.data.email || null,
						address: parsed.data.address || null,
						profession: parsed.data.profession || null,
						birthDate: parsed.data.birthDate,
						discount: discountName,
						gender: parsed.data.gender,
						referralSource: parsed.data.referralSource || null,
						consultationReason: parsed.data.consultationReason || null,
						intakeData: parsed.data.intakeData || {},
					},
				);

				if (photoUrl) {
					await db.update(clients).set({ photoUrl }).where(eq(clients.id, id));
				}
			} catch (e: unknown) {
				console.error("Failed to sync update to Google Contacts:", e);
				const err = e as { message?: string; code?: number };
				if (needsReauth(e)) {
					return { error: googleErrorMessage(e, "Google Contacts") };
				}
				if (err.code === 404) {
					// skip
				} else {
					return {
						error: "Failed to sync with Google Contacts. Please try again.",
					};
				}
			}
		}

		revalidatePath("/clients");
		return { success: true, stillStopped };
	} catch (error) {
		return { error: "Failed to update client", ref: logServerError("Error updating client", error) };
	}
}

export async function deleteClientAction(id: string) {
	const user = await requireUser();

	try {
		const client = await db.query.clients.findFirst({
			where: eq(clients.id, id),
		});

		if (client?.googleContactResourceName) {
			let accessToken: string;
			try {
				accessToken = await getValidAccessToken(user.id);
				const { deleteContact } = await import("@/services/google");
				await deleteContact(
					accessToken,
					client.googleContactResourceName,
				);
			} catch (e: unknown) {
				console.error("Failed to sync delete to Google Contacts:", e);
				if (needsReauth(e)) {
					return { error: googleErrorMessage(e, "Google Contacts") };
				}
			}
		}

		await db.delete(clients).where(eq(clients.id, id));
		revalidatePath("/clients");
		return { success: true };
	} catch (error) {
		return { error: "Failed to delete client", ref: logServerError("Error deleting client", error) };
	}
}

export async function getGoogleContactPhotoAction(
	resourceName: string,
	clientId?: string,
) {
	const user = await requireUser();

	// A missing photo is never worth signing her out: without Google, no photo.
	let accessToken: string;
	try {
		accessToken = await getValidAccessToken(user.id);
	} catch {
		return { success: true, url: undefined };
	}

	let phone: string | undefined;
	if (clientId) {
		try {
			const client = await db.query.clients.findFirst({
				where: eq(clients.id, clientId),
				columns: { phone: true },
			});
			phone = client?.phone;
		} catch {
			// skip
		}
	}

	const { getContactPhoto } = await import("@/services/google");
	const { photoUrl, newResourceName } = await getContactPhoto(accessToken, resourceName, phone);

	if (clientId && (photoUrl || newResourceName)) {
		try {
			const updates: Record<string, string> = {};
			if (photoUrl) updates.photoUrl = photoUrl;
			if (newResourceName) updates.googleContactResourceName = newResourceName;
			await db
				.update(clients)
				.set(updates)
				.where(eq(clients.id, clientId));
		} catch (err) {
			console.error("Failed to cache photo URL:", err);
		}
	}

	return { success: true, url: photoUrl };
}
