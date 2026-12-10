import { clsx, type ClassValue } from "clsx";
import { twMerge } from "tailwind-merge";

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs));
}

// The text with its first letter in capitals: a lowercase phrase that starts
// a line ("resets in 35m", "since reset").
export function capitalized(text: string): string {
  return text.charAt(0).toUpperCase() + text.slice(1);
}
