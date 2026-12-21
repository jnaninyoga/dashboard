import { markAgreedAction } from "@/lib/actions/whatsapp/consent";
import { deleteClientListAction, saveClientListAction } from "@/lib/actions/whatsapp/lists";
import {
	getComposerAction,
	getPresetClientsAction,
	previewAudienceAction,
	searchClientsAction,
	sendWhatsappAction,
} from "@/lib/actions/whatsapp/messages";

/** What New message asks the server. The playground gives it made-up answers. */
export const whatsappApi = {
	composer: getComposerAction,
	group: getPresetClientsAction,
	search: searchClientsAction,
	audience: previewAudienceAction,
	markAgreed: markAgreedAction,
	saveList: saveClientListAction,
	deleteList: deleteClientListAction,
	send: sendWhatsappAction,
};
export type WhatsappApi = typeof whatsappApi;
