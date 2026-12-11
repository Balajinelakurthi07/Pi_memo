import { useState } from "react";
import { Header, type AppView } from "./components/Header";
import { OverviewView } from "./components/OverviewView";
import { PlaygroundView } from "./components/PlaygroundView";

export function App() {
  const [activeView, setActiveView] = useState<AppView>("overview");

  const handleNavigate = (view: AppView, sectionId?: string) => {
    setActiveView(view);
    if (view === "overview" && sectionId) {
      window.requestAnimationFrame(() => {
        const el = document.getElementById(sectionId);
        el?.scrollIntoView({ behavior: "smooth" });
      });
    } else {
      window.scrollTo({ top: 0, behavior: "smooth" });
    }
  };

  return (
    <div className="min-h-screen bg-white text-[#1D211D]">
      <Header activeView={activeView} onNavigate={handleNavigate} />
      {activeView === "overview" ? (
        <OverviewView onLaunchPlayground={() => handleNavigate("playground")} />
      ) : (
        <PlaygroundView />
      )}
    </div>
  );
}

export default App;
