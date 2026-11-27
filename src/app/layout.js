import "./globals.css";

export const metadata = {
  title: "ScholarForge AI",
  description: "Q1/Q2 Akademik Redaktor",
};

export default function RootLayout({ children }) {
  return (
    <html lang="az">
      <body>{children}</body>
    </html>
  );
}

