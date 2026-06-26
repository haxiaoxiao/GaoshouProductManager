"use client";

import Sidebar from "./Sidebar";
import LeftWorkspace from "./LeftWorkspace";
import RightChatPanel from "./RightChatPanel";
import { useNavigationActions } from "@/components/copilot/actions/useNavigationActions";
import { useProductActions } from "@/components/copilot/actions/useProductActions";
import { usePathActions } from "@/components/copilot/actions/usePathActions";

export default function AppShell() {
  useNavigationActions();
  useProductActions();
  usePathActions();
  return (
    <div className="flex h-screen w-screen overflow-hidden bg-background">
      <Sidebar />
      <main className="flex-1 overflow-hidden">
        <LeftWorkspace />
      </main>
      <aside className="w-[420px] shrink-0 h-full border-l border-border bg-card">
        <RightChatPanel />
      </aside>
    </div>
  );
}