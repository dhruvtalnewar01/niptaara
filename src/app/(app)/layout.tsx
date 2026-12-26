import "./v2-shell.css";
import { V2WorkspaceProvider } from "@/components/v2/V2WorkspaceProvider";
import { AppShell } from "@/components/v2/AppShell";

export default function AppShellLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <V2WorkspaceProvider>
      <AppShell>{children}</AppShell>
    </V2WorkspaceProvider>
  );
}
