import { useEffect, useState } from "react";
import { Copy, ExternalLink, RefreshCw } from "lucide-react";
import { useT } from "../../i18n";
import { backend } from "../../services/backend";
import { openContextMenu } from "../../stores/contextMenuStore";
import { useUiStore } from "../../stores/uiStore";

interface HtmlPreviewProps {
  rootPath: string | null;
  filePath: string;
  content: string;
  reloadToken: number;
  disablePointerEvents?: boolean;
}

export function HtmlPreview({
  rootPath,
  filePath,
  content,
  reloadToken,
  disablePointerEvents = false,
}: HtmlPreviewProps) {
  const t = useT();
  const [baseUrl, setBaseUrl] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState<boolean>(backend.isTauri);

  useEffect(() => {
    let cancelled = false;
    if (!backend.isTauri) {
      setBaseUrl(null);
      setError(null);
      setLoading(false);
      return;
    }

    setLoading(true);
    setError(null);
    backend
      .startPreviewServer(rootPath, filePath)
      .then((url) => {
        if (cancelled) return;
        setBaseUrl(url);
        setLoading(false);
      })
      .catch((err) => {
        if (cancelled) return;
        setError(String(err));
        setLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [rootPath, filePath]);

  if (error) {
    return (
      <div className="w-full h-full flex flex-col items-center justify-center bg-[#FFFFFF] text-[12px] text-[#595959] px-6 select-none">
        <div className="px-5 py-4 bg-[#F2F2F2] border border-[#D1D1D1] rounded-[3px] text-center max-w-md">
          <div className="font-semibold text-[#C93B3B] mb-1">{t("editor.html.serverError")}</div>
          <p className="text-[#787878] break-all">{error}</p>
        </div>
      </div>
    );
  }

  if (loading && !baseUrl) {
    return (
      <div className="w-full h-full flex items-center justify-center bg-[#FFFFFF] text-[12px] text-[#787878] select-none">
        {t("editor.html.startingServer")}
      </div>
    );
  }

  const pointerCls = disablePointerEvents ? "pointer-events-none" : "";

  const handleContextMenu = (e: React.MouseEvent) => {
    e.preventDefault();
    e.stopPropagation();
    openContextMenu(e.clientX, e.clientY, [
      {
        label: t("editor.html.reloadPreview"),
        icon: <RefreshCw size={13} strokeWidth={1.6} />,
        onClick: () => useUiStore.getState().bumpHtmlPreviewVersion(),
      },
      {
        label: t("editor.html.openExternal"),
        icon: <ExternalLink size={13} strokeWidth={1.6} />,
        disabled: !baseUrl,
        onClick: () => {
          if (baseUrl) void backend.openExternalUrl(baseUrl);
        },
      },
      {
        label: t("editor.html.copyUrl"),
        icon: <Copy size={13} strokeWidth={1.6} />,
        disabled: !baseUrl,
        onClick: () => {
          if (baseUrl) {
            void navigator.clipboard?.writeText(baseUrl);
            useUiStore.getState().setStatusMessage(t("editor.html.copiedUrl", { url: baseUrl }));
          }
        },
      },
    ]);
  };

  if (baseUrl) {
    const src = reloadToken > 0 ? `${baseUrl}?_houxue_r=${reloadToken}` : baseUrl;
    return (
      <div
        onContextMenu={handleContextMenu}
        className="w-full h-full bg-[#FFFFFF] overflow-hidden"
      >
        <iframe
          title={`HTML Preview: ${filePath}`}
          src={src}
          className={`w-full h-full border-0 bg-white ${pointerCls}`}
        />
      </div>
    );
  }

  // Non-Tauri browser dev fallback: render via srcDoc
  return (
    <div
      onContextMenu={handleContextMenu}
      className="w-full h-full bg-[#FFFFFF] overflow-hidden"
    >
      <iframe
        key={`${filePath}-${reloadToken}`}
        title={`HTML Preview: ${filePath}`}
        srcDoc={content}
        className={`w-full h-full border-0 bg-white ${pointerCls}`}
      />
    </div>
  );
}
