import { TerminalPanel } from "../terminal/TerminalPanel";

interface MobileTerminalViewProps {
  rootPath: string | null;
  activated: boolean;
}

export function MobileTerminalView({ rootPath, activated }: MobileTerminalViewProps) {
  if (!activated) return null;
  return (
    <div
      className="h-full w-full flex flex-col overflow-hidden"
      style={{ backgroundColor: "var(--m-bg)", color: "var(--m-text)" }}
    >
      <TerminalPanel key={rootPath ?? ""} />
    </div>
  );
}
