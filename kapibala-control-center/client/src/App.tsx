/*
 * Neo-Archive Ops 应用入口提醒：
 * 路由必须清晰区分前台 rebuild live 与后台 control center，
 * 同时保证主题与共享业务层在两个页面之间保持一致。
 */

import { Toaster } from "@/components/ui/sonner";
import { TooltipProvider } from "@/components/ui/tooltip";
import { Route, Switch } from "wouter";
import ErrorBoundary from "./components/ErrorBoundary";
import { KapibalaDataProvider } from "./contexts/KapibalaDataContext";
import { ThemeProvider } from "./contexts/ThemeContext";
import AdminPage from "./pages/AdminPage";
import Home from "./pages/Home";
import NotFound from "./pages/NotFound";

function Router() {
  return (
    <Switch>
      <Route path="/" component={Home} />
      <Route path="/admin" component={AdminPage} />
      <Route path="/404" component={NotFound} />
      <Route component={NotFound} />
    </Switch>
  );
}

function App() {
  return (
    <ErrorBoundary>
      <ThemeProvider defaultTheme="light" switchable>
        <KapibalaDataProvider>
          <TooltipProvider>
            <Toaster richColors closeButton position="top-right" />
            <Router />
          </TooltipProvider>
        </KapibalaDataProvider>
      </ThemeProvider>
    </ErrorBoundary>
  );
}

export default App;
