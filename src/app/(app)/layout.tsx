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
          let touched = false;
          const retried = new Set();
          for (const name of ['input', 'pointerdown', 'keydown']) {
            addEventListener(name, () => { touched = true; }, opts);
          }
          addEventListener('pagehide', stop, opts);
          addEventListener('niptaara:ready', stop, opts);
          addEventListener('error', e => {
            const src = e.target instanceof HTMLScriptElement ? e.target.src : '';
            if (!src.startsWith(location.origin + '/_next/static/chunks/')) return;
            if (location.pathname !== '/workspace') return;
            if (touched) {
              // Never reload over a draft. Retry only the failed async bundle.
              if (!e.target.async || retried.has(src) || !e.target.isConnected) return;
              retried.add(src);
              e.stopImmediatePropagation();
              const original = e.target;
              const retry = document.createElement("script");
              retry.async = true;
              retry.nonce = original.nonce;
              retry.integrity = original.integrity;
              retry.onload = () => original.dispatchEvent(new Event("load"));
              retry.onerror = () => original.dispatchEvent(new Event("error"));
              retry.src = src;
              document.head.appendChild(retry);
              return;
            }
            try {
              if (sessionStorage.getItem('niptaara.chunkRetry')) return;
              sessionStorage.setItem('niptaara.chunkRetry','1');
              stop();
              location.reload();
            } catch { stop(); }
          }, opts);
          setTimeout(stop, 120000);
        })()
      ` }} />
      <AppShell>{children}</AppShell>
    </V2WorkspaceProvider>
  );
}
