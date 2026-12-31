import { markAgreedAction } from "@/lib/actions/whatsapp/consent";
import { deleteClientListAction, saveClientListAction } from "@/lib/actions/whatsapp/lists";
import {
	getComposerAction,
	getPresetClientsAction,
	previewAudienceAction,
	searchClientsAction,
	sendWhatsappAction,
} from "@/lib/actions/whatsapp/messages";
import { uploadFile } from "@/lib/utils/upload-file";

/** What New message asks the server. The playground gives it made-up answers. */
export const whatsappApi = {
	composer: getComposerAction,
	group: getPresetClientsAction,
	search: searchClientsAction,
	audience: previewAudienceAction,
	markAgreed: markAgreedAction,
	saveList: saveClientListAction,
	deleteList: deleteClientListAction,
	upload: (id: string, file: Parameters<typeof uploadFile>[1], options: Parameters<typeof uploadFile>[2]) =>
		uploadFile(`/api/whatsapp/files/${id}`, file, options),
	send: sendWhatsappAction,
};
export type WhatsappApi = typeof whatsappApi;
