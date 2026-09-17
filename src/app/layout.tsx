import type { Metadata } from "next";
import { Inter } from "next/font/google";
import { Toaster } from "@/components/ui/sonner";
import { Providers } from "./providers";
import "./globals.css";

// Same body font as helium-production. Gatwick, the display face, is loaded
// from /public/fonts in globals.css and used for headings.
const inter = Inter({
  subsets: ["latin"],
  display: "swap",
  variable: "--font-inter",
});

export const metadata: Metadata = {
  title: "Helium Installation Search",
  description: "Upload installation sheets and search every record in one place.",
};

export default function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <html lang="en" className={`${inter.variable} h-full antialiased`}>
      <body className="min-h-full flex flex-col">
        <Providers>{children}</Providers>
        {/* theme="light" is not optional. The shadcn Toaster reads next-themes,
            which defaults to "system" with no provider mounted, so on a machine
            set to dark mode the toasts came out dark on a light page. */}
        <Toaster richColors position="top-center" theme="light" />
      </body>
    </html>
  );
}
//pushing code 