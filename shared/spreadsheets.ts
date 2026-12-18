import { z } from "zod";

const pageToken = z.string().min(1).max(4096);
export const listSpreadsheetsInput = z.object({ pageToken: pageToken.optional() }).strict();
export const spreadsheetPage = z.object({
  files: z
    .array(z.object({ id: z.string().regex(/^[\w-]{1,256}$/), name: z.string().max(4096) }))
    .max(50),
  nextPageToken: pageToken.optional(),
  incompleteSearch: z.boolean().optional(),
});
export type SpreadsheetPage = z.output<typeof spreadsheetPage>;
