import { AppHeader } from "@/components/layout/AppHeader";

export default function AppShellLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <div className="niptaara-app-bg min-h-screen text-[#0F172A] flex flex-col">
      <AppHeader />
      <main className="flex-1 w-full">{children}</main>
    </div>
  );
}
