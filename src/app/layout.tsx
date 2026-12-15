import type { Metadata, Viewport } from "next";
import "./globals.css";
import { ThemeWatcher } from "@/components/app/theme-picker";
import { themeInitScript } from "@/lib/theme";

export const metadata: Metadata = {
  title: "daymark — Habit Tracker",
  description: "Habits, Tageswerte, Termine und Aufgaben an einem Ort.",
  appleWebApp: { capable: true, title: "daymark", statusBarStyle: "default" },
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
  themeColor: [
    { media: "(prefers-color-scheme: light)", color: "#f4f5f0" },
    { media: "(prefers-color-scheme: dark)", color: "#0f1412" },
  ],
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    // The inline script sets the saved design on <html> before first paint, so React must accept those attributes.
    <html lang="de" className="h-full antialiased" suppressHydrationWarning>
      <head>
        <script dangerouslySetInnerHTML={{ __html: themeInitScript }} />
      </head>
      <body className="min-h-full">
        <ThemeWatcher />
        {children}
      </body>
    </html>
  );
}
