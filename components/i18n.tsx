"use client";

import { createContext, useContext } from "react";
import { messages, type Messages } from "@/lib/i18n";

export const I18nContext = createContext<Messages>(messages.en);

export function useT(): Messages {
  return useContext(I18nContext);
}
