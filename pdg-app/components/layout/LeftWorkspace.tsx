"use client";

import { useAppStore } from "@/lib/store/useAppStore";
import HomePanel from "@/components/workspace/HomePanel";
import TasksPanel from "@/components/workspace/TasksPanel";
import ProgressPanel from "@/components/workspace/ProgressPanel";
import ResultPanel from "@/components/workspace/ResultPanel";
import PathEditorPanel from "@/components/workspace/PathEditorPanel";
import SettingsPanel from "@/components/workspace/SettingsPanel";

export default function LeftWorkspace() {
  const activePanel = useAppStore((s) => s.activePanel);

  const renderPanel = () => {
    switch (activePanel) {
      case "tasks":
        return <TasksPanel />;
      case "progress":
        return <ProgressPanel />;
      case "result":
        return <ResultPanel />;
      case "path-editor":
        return <PathEditorPanel />;
      case "settings":
        return <SettingsPanel />;
      case "home":
      default:
        return <HomePanel />;
    }
  };

  return (
    <div className="h-full overflow-y-auto overflow-x-hidden px-8 py-6 scroll-smooth">
      {renderPanel()}
    </div>
  );
}