/*
 * Neo-Archive Ops 组件风格提醒：
 * 主题切换必须像“值班状态转换”而不是普通开关，强调档案审阅台与夜间中控台之间的气氛切换。
 */

import { Button } from "@/components/ui/button";
import { useTheme } from "@/contexts/ThemeContext";
import { MoonStar, SunMedium } from "lucide-react";

export function ThemeToggle() {
  const { theme, toggleTheme } = useTheme();

  return (
    <Button
      type="button"
      variant="outline"
      onClick={toggleTheme}
      className="archive-chip border-white/25 bg-white/10 text-foreground backdrop-blur hover:bg-white/14 dark:border-white/10 dark:bg-white/5"
    >
      {theme === "light" ? <MoonStar className="h-4 w-4" /> : <SunMedium className="h-4 w-4" />}
      <span>{theme === "light" ? "切入夜班" : "恢复日班"}</span>
    </Button>
  );
}
