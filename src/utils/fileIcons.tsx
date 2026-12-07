import {
  FileText,
  FileCode2,
  FileJson,
  FileImage,
  Folder,
  FolderOpen,
  File,
  Terminal,
  Settings2,
} from "lucide-react";
import type { GitFileStatusKind } from "../types/models";

export function FileTypeIcon({
  name,
  isDir,
  isOpen,
  size = 14,
}: {
  name: string;
  isDir?: boolean;
  isOpen?: boolean;
  size?: number;
}) {
  if (isDir) {
    return isOpen ? (
      <FolderOpen size={size} strokeWidth={1.5} className="text-[#6C707E] shrink-0" />
    ) : (
      <Folder size={size} strokeWidth={1.5} className="text-[#6C707E] shrink-0" />
    );
  }
  const lower = name.toLowerCase();
  if (lower.endsWith(".md") || lower.endsWith(".markdown")) {
    return <FileText size={size} strokeWidth={1.5} className="text-[#3574F0] shrink-0" />;
  }
  if (lower.endsWith(".json") || lower.endsWith(".yaml") || lower.endsWith(".yml")) {
    return <FileJson size={size} strokeWidth={1.5} className="text-[#6C707E] shrink-0" />;
  }
  if (/\.(png|jpg|jpeg|webp|gif|svg|bmp)$/i.test(lower)) {
    return <FileImage size={size} strokeWidth={1.5} className="text-[#067D17] shrink-0" />;
  }
  if (/\.(ts|tsx|js|jsx|rs|py|html|css|scss)$/i.test(lower)) {
    return <FileCode2 size={size} strokeWidth={1.5} className="text-[#6C707E] shrink-0" />;
  }
  if (/\.(sh|ps1|bat|cmd)$/i.test(lower)) {
    return <Terminal size={size} strokeWidth={1.5} className="text-[#6C707E] shrink-0" />;
  }
  if (/\.(toml|ini|conf|env)$/i.test(lower)) {
    return <Settings2 size={size} strokeWidth={1.5} className="text-[#6C707E] shrink-0" />;
  }
  return <File size={size} strokeWidth={1.5} className="text-[#6C707E] shrink-0" />;
}

export function gitStatusTextClass(status?: GitFileStatusKind): string {
  switch (status) {
    case "M":
    case "R":
      return "text-[#0B57D0]";
    case "A":
    case "U":
      return "text-[#067D17]";
    case "D":
      return "text-[#6C707E] line-through";
    case "C":
      return "text-[#C93B3B]";
    default:
      return "text-[#080808]";
  }
}
