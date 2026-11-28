import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "daymark — Habit Tracker",
  description: "Ein ruhiger Überblick über deine fünf täglichen Habits.",
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="de" className="h-full antialiased">
      <body className="min-h-full flex flex-col">{children}</body>
    </html>
  );
}
