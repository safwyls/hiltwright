/** What went wrong, as the owner reads it: without the leading "Error: ", nor the wording Electron adds to a refusal from main. */
export const errorText = (err: unknown): string => String(err).replace(/^Error: (Error invoking remote method '[^']+': Error: )?/, '');
