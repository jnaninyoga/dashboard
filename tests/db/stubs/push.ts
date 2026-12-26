/** What her phone would have been told. */
export const pushed: { title: string; body: string; url: string; tag: string }[] = [];
export const sendPush = async (notification: (typeof pushed)[number]) => void pushed.push(notification);
export const sendRequestPush = async () => {};
