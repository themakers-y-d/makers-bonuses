"use client";

import { Toaster } from "@/components/ui/sonner";

// Bottom, above the tab bar: the undo is where the thumb is. Inside the theme
// provider, so a toast follows the app's day/night choice, not the phone's.
// The tab bar is 64px plus the home-indicator area on a Face ID iPhone.
const ABOVE_TABS = "calc(env(safe-area-inset-bottom) + 76px)";

export function AppToaster() {
  return (
    <Toaster
      richColors
      position="bottom-center"
      dir="rtl"
      containerAriaLabel="התראות"
      offset={{ bottom: ABOVE_TABS }}
      mobileOffset={{ bottom: ABOVE_TABS }}
    />
  );
}
