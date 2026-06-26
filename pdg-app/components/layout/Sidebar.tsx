"use client";

import { useAppStore, type PanelKey } from "@/lib/store/useAppStore";
import {
  Home,
  ListTodo,
  Clock,
  FileOutput,
  FileEdit,
  Settings,
  Moon,
  Sun,
} from "lucide-react";
import { useEffect, useState } from "react";

const NAV_ITEMS: {
  key: PanelKey;
  label: string;
  icon: React.ComponentType<{ className?: string }>;
}[] = [
  { key: "home", label: "首页", icon: Home },
  { key: "tasks", label: "任务", icon: ListTodo },
  { key: "progress", label: "进度", icon: Clock },
  { key: "result", label: "结果", icon: FileOutput },
  { key: "path-editor", label: "路径", icon: FileEdit },
  { key: "settings", label: "设置", icon: Settings },
];

export default function Sidebar() {
  const activePanel = useAppStore((s) => s.activePanel);
  const setActivePanel = useAppStore((s) => s.setActivePanel);
  const [isDark, setIsDark] = useState(false);

  useEffect(() => {
    const saved = localStorage.getItem("pdg-theme");
    const prefersDark =
      saved === "dark" ||
      (!saved && window.matchMedia("(prefers-color-scheme: dark)").matches);
    setIsDark(prefersDark);
    document.documentElement.classList.toggle("dark", prefersDark);
  }, []);

  const toggleTheme = () => {
    const next = !isDark;
    setIsDark(next);
    document.documentElement.classList.toggle("dark", next);
    localStorage.setItem("pdg-theme", next ? "dark" : "light");
  };

  return (
    <nav className="w-16 h-full flex flex-col items-center py-4 gap-1 bg-card border-r border-border">
      {/* Logo */}
      <div className="w-9 h-9 rounded-lg bg-primary flex items-center justify-center mb-4">
        <span className="text-sm font-bold text-primary-foreground">P</span>
      </div>

      {/* Nav Items */}
      <div className="flex-1 flex flex-col gap-1">
        {NAV_ITEMS.map(({ key, label, icon: Icon }) => {
          const active = activePanel === key;
          return (
            <button
              key={key}
              onClick={() => setActivePanel(key)}
              title={label}
              className={`relative w-10 h-10 flex items-center justify-center rounded-lg transition-all duration-200 group ${
                active
                  ? "bg-primary text-primary-foreground shadow-sm"
                  : "text-muted-foreground hover:bg-accent hover:text-accent-foreground"
              }`}
            >
              <Icon className="h-[18px] w-[18px]" />
              {/* Tooltip */}
              <span className="absolute left-full ml-2 px-2 py-1 text-xs rounded-md bg-popover text-popover-foreground border border-border shadow-md opacity-0 pointer-events-none group-hover:opacity-100 transition-opacity whitespace-nowrap z-50">
                {label}
              </span>
            </button>
          );
        })}
      </div>

      {/* Theme Toggle */}
      <button
        onClick={toggleTheme}
        title={isDark ? "切换亮色" : "切换暗色"}
        className="w-10 h-10 flex items-center justify-center rounded-lg text-muted-foreground hover:bg-accent hover:text-accent-foreground transition-colors"
      >
        {isDark ? <Sun className="h-[18px] w-[18px]" /> : <Moon className="h-[18px] w-[18px]" />}
      </button>
    </nav>
  );
}