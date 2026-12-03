import type { Metadata } from "next";
import type { ReactNode } from "react";

export const metadata: Metadata = {
  title: "InSync",
  description: "Syncing creative teams for Instagram: upload, vote, edit and post together.",
};

export default function PostitLayout({ children }: { children: ReactNode }) {
  return (
    <>
      <link rel="preconnect" href="https://fonts.googleapis.com" />
      <link rel="preconnect" href="https://fonts.gstatic.com" crossOrigin="anonymous" />
      <link
        rel="stylesheet"
        href="https://fonts.googleapis.com/css2?family=Funnel+Sans:wght@400;500;600;700&family=Funnel+Display:wght@400;500;600;700&family=Fira+Code:wght@400..600&display=swap"
      />
      {children}
    </>
  );
}
