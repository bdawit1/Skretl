import type { Metadata, Viewport } from "next";
import { Outfit } from "next/font/google";
import "./globals.css";

// A free geometric sans close to the PL site's bold, tightly tracked type.
const outfit = Outfit({
  variable: "--font-outfit",
  subsets: ["latin"],
});

export const metadata: Metadata = {
  title: "Skrtel | Daily Premier League player guessing game",
  description: "Guess the mystery Premier League player in 8 tries. A new player every day.",
};

export const viewport: Viewport = {
  themeColor: "#0C33FF",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en" className={outfit.variable}>
      <body>{children}</body>
    </html>
  );
}
