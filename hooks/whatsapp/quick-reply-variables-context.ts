import { createContext, useContext } from "react";

import type { QuickReplyVariable } from "@/lib/whatsapp-quick-reply-variables";

const NO_VARIABLES: readonly QuickReplyVariable[] = [];

/**
 * Fields of the open conversation's lead, provided by the screen that owns the chat.
 * Without a provider the saved messages are inserted exactly as written.
 */
export const QuickReplyVariablesContext = createContext<readonly QuickReplyVariable[]>(NO_VARIABLES);

export const useQuickReplyVariables = () => useContext(QuickReplyVariablesContext);
