"use client";

import { useCopilotAction, useCopilotReadable } from "@copilotkit/react-core";
import { useAppStore, type PathDraft, type PathStep } from "@/lib/store/useAppStore";

export function usePathActions() {
  const drafts = useAppStore((s) => s.drafts);
  const addDraft = useAppStore((s) => s.addDraft);
  const updateDraft = useAppStore((s) => s.updateDraft);
  const deleteDraft = useAppStore((s) => s.deleteDraft);
  const setActivePanel = useAppStore((s) => s.setActivePanel);

  // 暴露路径草稿给 AI
  useCopilotReadable({
    description: "用户的路径草稿列表（演示路径方案）",
    value: drafts.length > 0
      ? drafts.map((d) => `${d.name} (${d.steps.length}步) [id:${d.id}]`).join(", ")
      : "暂无草稿",
  });

  // 创建路径草稿
  useCopilotAction({
    name: "createPathDraft",
    description: "创建一个新的演示路径草稿。当用户想保存一个演示方案时调用。",
    parameters: [
      { name: "name", type: "string", description: "草稿名称", required: true },
      { name: "url", type: "string", description: "目标产品 URL", required: false },
      {
        name: "steps",
        type: "object[]",
        description: "路径步骤数组",
        required: true,
        attributes: [
          { name: "type", type: "string", description: "步骤类型: click/input/scroll/navigate/hover/wait/keypress", required: true },
          { name: "target", type: "string", description: "操作目标元素选择器或描述", required: false },
          { name: "value", type: "string", description: "输入值（type为input时必填）", required: false },
          { name: "description", type: "string", description: "步骤描述", required: true },
          { name: "highlight", type: "boolean", description: "是否为重点步骤", required: false },
        ],
      },
    ],
    handler: async({ name, url, steps }) => {
      const draft: PathDraft = {
        id: crypto.randomUUID(),
        name,
        url: url || undefined,
        steps: (steps as Array<Record<string, unknown>>).map((s) => ({
          id: crypto.randomUUID(),
          type: (s.type as PathStep["type"]) || "click",
          target: s.target as string | undefined,
          value: s.value as string | undefined,
          description: s.description as string | undefined,
          highlight: !!(s.highlight),
        })),
        createdAt: Date.now(),
        updatedAt: Date.now(),
      };
      addDraft(draft);
      setActivePanel("path-editor");
      return `路径草稿「${name}」已创建（${draft.steps.length} 步），已切换到路径编辑器。`;
    },
  });

  // 删除路径草稿
  useCopilotAction({
    name: "deletePathDraft",
    description: "删除指定的路径草稿。当用户说'删除草稿''移除这个方案'时调用。",
    parameters: [
      { name: "id", type: "string", description: "草稿 ID", required: true },
    ],
    handler: async ({ id }) => {
      deleteDraft(id);
      return "路径草稿已删除";
    },
  });
}