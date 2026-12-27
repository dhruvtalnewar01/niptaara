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
      {/* A tab can outlive a deployment. Retry a missing Next chunk once per tab,
          only on an untouched workspace, without collecting or forwarding inputs. */}
      <script dangerouslySetInnerHTML={{ __html: `
        (() => {
          if (location.pathname !== '/workspace' || window.__niptaaraBoot) return;
          window.__niptaaraBoot = true;
          const cancel = new AbortController();
          const stop = () => cancel.abort();
          const opts = {capture: true, signal: cancel.signal};
          for (const name of ['input', 'pointerdown', 'keydown', 'pagehide']) {
            addEventListener(name, stop, opts);
          }
          addEventListener('error', e => {
            const src = e.target instanceof HTMLScriptElement ? e.target.src : '';
            if (!src.startsWith(location.origin + '/_next/static/chunks/')) return;
            try {
              if (location.pathname !== '/workspace' || sessionStorage.getItem('niptaara.chunkRetry')) return;
              sessionStorage.setItem('niptaara.chunkRetry','1');
              stop();
              location.reload();
            } catch { stop(); }
          }, opts);
          setTimeout(stop, 30000);
        })()
      ` }} />
      <AppShell>{children}</AppShell>
    </V2WorkspaceProvider>
  );
}
