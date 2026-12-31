// Google stays out of the tests: the token and contact calls answer without the network.
export const getValidAccessToken = async () => "token";
export const googleErrorMessage = () => "google error";
export const needsReauth = () => false;
export const syncClientToGoogleContacts = async () => ({ resourceName: null, photoUrl: null });
export const updateClientInGoogleContacts = async () => null;
