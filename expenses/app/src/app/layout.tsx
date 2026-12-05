import type { Metadata, Viewport } from "next";
import "./globals.css";

// Fonts are self-hosted (@font-face in globals.css → /makers-fonts/*):
// Assistant (free, SIL OFL) for everything. No third-party font requests.

export const metadata: Metadata = {
  title: "הוצאות",
  description: "דיווח הוצאות מהטלפון. גישה אישית בלבד",
  manifest: "/manifest.webmanifest",
  appleWebApp: { capable: true, title: "הוצאות", statusBarStyle: "default" },
  icons: {
    icon: [
      { url: "/icons/icon-192.png", sizes: "192x192", type: "image/png" },
      { url: "/icons/icon-512.png", sizes: "512x512", type: "image/png" },
    ],
    apple: [{ url: "/icons/apple-touch-icon.png", sizes: "180x180" }],
  },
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
      </body>
    </html>
  );
}
