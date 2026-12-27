import type { Metadata, Viewport } from "next";
import { Toaster } from "@/components/ui/sonner";
import "./globals.css";
import "./training.css";
import "./workout.css";

// The font is self hosted (@font-face in globals.css, public/makers-fonts):
// Assistant, free under the SIL Open Font License. No third party requests.

export const metadata: Metadata = {
  title: "האימונים שלי",
  description: "יומן אימונים אישי",
  manifest: "/manifest.webmanifest",
  appleWebApp: { capable: true, title: "האימונים שלי", statusBarStyle: "default" },
  icons: {
    icon: [
      { url: "/icons/icon-192.png", sizes: "192x192", type: "image/png" },
      { url: "/icons/icon-512.png", sizes: "512x512", type: "image/png" },
    ],
    apple: [{ url: "/icons/apple-touch-icon.png", sizes: "180x180" }],
  },
  robots: { index: false, follow: false },
};

export const viewport: Viewport = {
  themeColor: "#fffbf1",
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
};

export default function RootLayout({
  children,
}: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="he" dir="rtl" className="h-full antialiased" suppressHydrationWarning>
      <body className="min-h-full flex flex-col">
        {children}
        <Toaster richColors position="top-center" dir="rtl" containerAriaLabel="התראות" />
      </body>
    </html>
  );
}
