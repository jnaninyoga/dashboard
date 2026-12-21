import { UseFormReturn, useWatch } from "react-hook-form";
import { getCountries } from "react-phone-number-input";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Calendar } from "@/components/ui/calendar";
import {
	Card,
	CardContent,
	CardDescription,
	CardHeader,
	CardTitle,
} from "@/components/ui/card";
import {
	FormControl,
	FormDescription,
	FormField,
	FormItem,
	FormLabel,
	FormMessage,
} from "@/components/ui/form";
import { Input } from "@/components/ui/input";
import { PhoneInput } from "@/components/ui/phone-input";
import {
	Popover,
	PopoverContent,
	PopoverTrigger,
} from "@/components/ui/popover";
import {
	Select,
	SelectContent,
	SelectItem,
	SelectTrigger,
	SelectValue,
} from "@/components/ui/select";
import { Switch } from "@/components/ui/switch";
import { Textarea } from "@/components/ui/textarea";
import { shortDay } from "@/lib/domain/clients/card";
import { phoneKey } from "@/lib/domain/requests/phone";
import { OK_HOW, type OkHow, switchedOn } from "@/lib/domain/whatsapp/consent";
import { type Discount, Gender, ReferralSource } from "@/lib/types";
import { formatMoney } from "@/lib/utils/currency";
import { studioDateString } from "@/lib/utils/time";
import { cn } from "@/lib/utils/ui";
import type { ClientFormValues } from "@/lib/validators";

import { format, isValid } from "date-fns";
import {
	Calendar as CalendarIcon,
	User,
} from "iconsax-reactjs";

interface StepPersonalDetailsProps {
	form: UseFormReturn<ClientFormValues>;
	discounts: Discount[];
	/** Where the client's phone stood on WhatsApp messages when the form opened. */
	whatsappBefore: { phone?: string; ok?: boolean; how?: OkHow; stoppedAt?: Date | null };
}

export function StepPersonalDetails({
	form,
	discounts,
	whatsappBefore,
}: StepPersonalDetailsProps) {
	const [phone, ok] = useWatch({ control: form.control, name: ["phone", "whatsappOk"] });
	const agrees = switchedOn(whatsappBefore, { phone, ok });
	const samePhone = phoneKey(phone ?? "") === phoneKey(whatsappBefore.phone ?? "");
	const stoppedAt = samePhone ? whatsappBefore.stoppedAt : null;

	return (
		<div className="space-y-6">
			<Card>
				<CardHeader>
					<CardTitle>Identity & Contact</CardTitle>
					<CardDescription>
						Basic information to identify and contact the client.
					</CardDescription>
				</CardHeader>
				<CardContent className="grid grid-cols-[minmax(0,1fr)] gap-4 sm:grid-cols-2">
					<FormField
						control={form.control}
						name="fullName"
						render={({ field }) => (
							<FormItem className="sm:col-span-2">
								<FormLabel>
									Full Name <span className="text-destructive">*</span>
								</FormLabel>
								<FormControl>
									<Input
										placeholder="e.g. Jane Doe"
										{...field}
										value={field.value ?? ""}
									/>
								</FormControl>
								<FormMessage />
							</FormItem>
						)}
					/>
					<FormField
						control={form.control}
						name="birthDate"
						render={({ field }) => (
							<FormItem className="flex flex-col">
								<FormLabel>
									Birth Date <span className="text-destructive">*</span>
								</FormLabel>
								<div className="flex gap-2">
									<FormControl>
										<Input
											placeholder="YYYY-MM-DD"
											{...field}
											value={field.value ?? ""}
											onChange={(e) => field.onChange(e.target.value)}
										/>
									</FormControl>
									<Popover>
										<PopoverTrigger asChild>
											<Button
												variant={"outline"}
												className={cn(
													"w-[40px] px-0",
													!field.value && "text-muted-foreground",
												)}
											>
												<CalendarIcon className="size-4" variant="Outline" />
											</Button>
										</PopoverTrigger>
										<PopoverContent className="w-auto p-0" align="end">
											<Calendar
												mode="single"
												selected={
													field.value && isValid(new Date(field.value))
														? new Date(field.value)
														: undefined
												}
												onSelect={(date) => {
													if (date) field.onChange(format(date, "yyyy-MM-dd"));
												}}
												disabled={(date) =>
													date > new Date() || date < new Date("1900-01-01")
												}
												autoFocus
												captionLayout="dropdown"
												startMonth={new Date(1900, 0)}
												endMonth={new Date(new Date().getFullYear(), 11)}
												classNames={{
													dropdown:
														"opacity-100 relative bg-background rounded px-1 py-0.5 mx-0.5 text-sm font-medium",
													caption_label: "hidden",
												}}
											/>
										</PopoverContent>
									</Popover>
								</div>
								<FormMessage />
							</FormItem>
						)}
					/>
					<FormField
						control={form.control}
						name="gender"
						render={({ field, fieldState }) => (
							<FormItem>
								<FormLabel>
									Gender <span className="text-destructive">*</span>
								</FormLabel>
								<Select
									onValueChange={field.onChange}
									defaultValue={field.value ?? undefined}
								>
									<FormControl>
										<SelectTrigger
											className={cn(
												"w-full",
												fieldState.error && "border-destructive",
											)}
										>
											<SelectValue placeholder="Select..." />
										</SelectTrigger>
									</FormControl>
									<SelectContent>
										<SelectItem
											value={Gender.MALE}
											className="focus:text-white focus:[&_svg]:text-info"
										>
											<User className="size-3.5 text-info" variant="Bulk" />
											<span className="text-foreground capitalize">Male</span>
										</SelectItem>
										<SelectItem
											value={Gender.FEMALE}
											className="focus:text-white focus:[&_svg]:text-pink-500"
										>
											<User className="size-3.5 text-pink-500" variant="Bulk" />
											<span className="text-foreground capitalize">Female</span>
										</SelectItem>
									</SelectContent>
								</Select>
								<FormMessage />
							</FormItem>
						)}
					/>
					<FormField
						control={form.control}
						name="phone"
						render={({ field }) => (
							<FormItem>
								<FormLabel>
									Phone Number <span className="text-destructive">*</span>
								</FormLabel>
								<FormControl>
									<PhoneInput
										placeholder="+212 6 12 34 56 78"
										defaultCountry="MA"
										// excluding Israel and Western Sahara does are not countries
										countries={getCountries().filter(
											(country) => country !== "IL" && country !== "EH",
										)}
										{...field}
									/>
								</FormControl>
								<FormMessage />
							</FormItem>
						)}
					/>
					<FormField
						control={form.control}
						name="email"
						render={({ field }) => (
							<FormItem>
								<FormLabel>Email Address</FormLabel>
								<FormControl>
									<Input
										placeholder="jane@example.com"
										type="email"
										{...field}
										value={field.value ?? ""}
									/>
								</FormControl>
								<FormMessage />
							</FormItem>
						)}
					/>
					<div className="grid gap-4 py-2 sm:col-span-2 sm:grid-cols-2">
						<FormField
							control={form.control}
							name="whatsappOk"
							render={({ field }) => (
								<FormItem className="flex items-start gap-3">
									<FormControl>
										<Switch checked={agrees} onCheckedChange={field.onChange} disabled={!!stoppedAt} className="mt-0.5" />
									</FormControl>
									<div className="grid gap-1">
										<FormLabel className="leading-snug">Agrees to WhatsApp messages</FormLabel>
										<FormDescription>
											{stoppedAt
												? `They asked to stop on ${shortDay(studioDateString(new Date(stoppedAt)))}. If they said yes again, record it on their profile, under WhatsApp.`
												: whatsappBefore.ok && !samePhone
													? "This number is new: turn it on only if they told you yes for it."
													: "Only if they told you yes. It counts for everyone on this phone."}
										</FormDescription>
									</div>
								</FormItem>
							)}
						/>
						{agrees ? (
							<FormField
								control={form.control}
								name="whatsappOkHow"
								render={({ field }) => (
									<FormItem>
										<FormLabel>How they agreed</FormLabel>
										<Select onValueChange={field.onChange} value={field.value}>
											<FormControl>
												<SelectTrigger className="w-full">
													<SelectValue />
												</SelectTrigger>
											</FormControl>
											<SelectContent>
												{Object.entries(OK_HOW).map(([how, label]) => (
													<SelectItem key={how} value={how}>
														{label}
													</SelectItem>
												))}
											</SelectContent>
										</Select>
										<FormMessage />
									</FormItem>
								)}
							/>
						) : null}
					</div>
					<FormField
						control={form.control}
						name="address"
						render={({ field }) => (
							<FormItem className="sm:col-span-2">
								<FormLabel>Address</FormLabel>
								<FormControl>
									<Textarea
										placeholder="e.g. 123 Yoga St."
										className="min-h-[80px] resize-none"
										{...field}
										value={field.value ?? ""}
									/>
								</FormControl>
								<FormMessage />
							</FormItem>
						)}
					/>
				</CardContent>
			</Card>

			<Card>
				<CardHeader>
					<CardTitle>Professional Context</CardTitle>
					<CardDescription>Status and referral details.</CardDescription>
				</CardHeader>
				<CardContent className="grid grid-cols-[minmax(0,1fr)] gap-4 sm:grid-cols-2">
					<FormField
						control={form.control}
						name="discountId"
						render={({ field }) => (
							<FormItem>
								<FormLabel>Discount</FormLabel>
								<Select
									onValueChange={field.onChange}
									value={field.value || undefined}
								>
									<FormControl>
										<SelectTrigger className="w-full">
											<SelectValue placeholder="No discount" />
										</SelectTrigger>
									</FormControl>
									<SelectContent>
										{discounts.map((cat) => (
											<SelectItem key={cat.id} value={cat.id}>
												<Badge className="rounded-full border-0 bg-secondary px-2 py-0.5 text-[10px] font-semibold tracking-wide text-secondary-foreground">
													{cat.name}
													{cat.discountValue &&
													cat.discountValue !== "0" &&
													cat.discountType === "percentage"
														? ` (${cat.discountValue}%)`
														: cat.discountValue && cat.discountValue !== "0"
															? ` (${formatMoney(cat.discountValue)})`
															: ""}
												</Badge>
											</SelectItem>
										))}
									</SelectContent>
								</Select>
								<FormMessage />
							</FormItem>
						)}
					/>
					<FormField
						control={form.control}
						name="profession"
						render={({ field }) => (
							<FormItem>
								<FormLabel>Profession</FormLabel>
								<FormControl>
									<Input
										placeholder="e.g. Teacher, Engineer"
										{...field}
										value={field.value ?? ""}
									/>
								</FormControl>
								<FormMessage />
							</FormItem>
						)}
					/>
					<FormField
						control={form.control}
						name="referralSource"
						render={({ field }) => (
							<FormItem className="sm:col-span-2">
								<FormLabel>Referral Source</FormLabel>
								<Select
									onValueChange={field.onChange}
									defaultValue={field.value ?? undefined}
								>
									<FormControl>
										<SelectTrigger className="w-full">
											<SelectValue placeholder="How did they hear about us?" />
										</SelectTrigger>
									</FormControl>
									<SelectContent>
										<SelectItem value={ReferralSource.SOCIAL_MEDIA}>
											Social Media
										</SelectItem>
										<SelectItem value={ReferralSource.WEBSITE}>
											Website
										</SelectItem>
										<SelectItem value={ReferralSource.FRIEND}>
											Friend
										</SelectItem>
										<SelectItem value={ReferralSource.PROFESSIONAL_NETWORK}>
											Professional Network
										</SelectItem>
										<SelectItem value={ReferralSource.OTHER}>Other</SelectItem>
									</SelectContent>
								</Select>
								<FormMessage />
							</FormItem>
						)}
					/>
				</CardContent>
			</Card>
		</div>
	);
}
