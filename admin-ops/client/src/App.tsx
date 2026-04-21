/*
Design reminder — 黑曜作战室：App 入口应保持干净克制，只负责根级布局、主题和通知容器，避免稀释指挥台的统一氛围。
*/

import Home from '@/pages/Home'
import { Toaster } from '@/components/ui/sonner'

export default function App() {
  return (
    <div className="min-h-screen bg-background text-foreground">
      <Home />
      <Toaster richColors position="top-right" />
    </div>
  )
}
