import { defineSettings } from "@getpaseo/plugin";
import { z } from "zod";

export const chatPreferences = defineSettings({
  id: "chat-preferences",
  scope: "device",
  version: 1,
  schema: z.object({ autoPasteService: z.boolean().default(false) }),
});
