import type { Metadata } from "next";
import { JetBrains_Mono, Plus_Jakarta_Sans } from "next/font/google";
import "./globals.css";

const plusJakarta = Plus_Jakarta_Sans({
  variable: "--font-sans-ui",
  subsets: ["latin"],
});

const jetbrainsMono = JetBrains_Mono({
  variable: "--font-mono-hud",
  subsets: ["latin"],
});

export const metadata: Metadata = {
  title: "Meme Cam — Live Reaction Camera",
  description:
    "Track your faces and hand gestures live on webcam and match them to reaction memes right in your browser.",
  openGraph: {
    title: "Meme Cam — Live Reaction Camera",
    description:
      "Real-time on-device AI gesture & expression reaction memes. Open the link and try all 24 triggers!",
    type: "website",
  },
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html
      lang="en"
      className={`${plusJakarta.variable} ${jetbrainsMono.variable} h-full antialiased dark`}
    >
      <body className="min-h-full flex flex-col bg-[#090a0f] text-zinc-100">
        {children}
      </body>
    </html>
  );
}
