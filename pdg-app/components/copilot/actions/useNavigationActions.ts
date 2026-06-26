"use client";

import { useCopilotAction, useCopilotReadable } from "@copilotkit/react-core";
import { useAppStore, type PanelKey } from "@/lib/store/useAppStore";

export function useNavigationActions() {
  const activePanel = useAppStore((s) => s.activePanel);
  const setActivePanel = useAppStore((s) => s.setActivePanel);

  // 把当前面板状态暴露给 AI
  useCopilotReadable({
    description: "当前激活的左侧功能面板名称",
    value: activePanel,
  });

  // 注册"切换面板"动作
  useCopilotAction({
    name: "navigateTo",
    description: "切换左侧 Workspace 到指定的功能面板。当用户说'打开设置''看看任务列表''回首页'时调用。",
    parameters: [
      {
        name: "panel",
        type: "string",
        description: "面板标识，可选值：home（首页）| tasks（任务列表）| progress（任务进度）| path-editor（路径编辑器）| settings（设置）",
        required: true,
      },
    ],
    handler: async ({ panel }) => {
      setActivePanel(panel as PanelKey);
      const panelNames: Record<string, string> = {
        home: "首页", tasks: "任务列表", progress: "任务进度",
        "path-editor": "路径编辑器", settings: "设置",
      };
      return `已切换到「${panelNames[panel] || panel}」面板`;
    },
  });
}