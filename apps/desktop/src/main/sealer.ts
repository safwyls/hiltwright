// Encrypts what must not be readable on disk, with a key the system keeps for this owner: Windows' data protection, or
// the Mac's keychain. Used for the ChatGPT sign-in (chatgptAuth.ts).

import { safeStorage } from 'electron';
import type { Sealer } from './chatgptAuth';

export const systemSealer: Sealer = {
  available: () => safeStorage.isAsyncEncryptionAvailable(),
  seal: async (text) => (await safeStorage.encryptStringAsync(text)).toString('base64'),
  open: async (sealed) => (await safeStorage.decryptStringAsync(Buffer.from(sealed, 'base64'))).result,
};
