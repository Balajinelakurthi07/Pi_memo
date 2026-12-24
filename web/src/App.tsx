import { Studio } from "./components/Studio";
import { useEffect, useState } from "react";
import { Header, type AppView } from "./components/Header";
import { OverviewView } from "./components/OverviewView";
import { PlaygroundView } from "./components/PlaygroundView";

export function App() {
  const [activeView, setActiveView] = useState<AppView>("overview");

  useEffect(() => {
    const id = location.hash.slice(1);
    if (id && !id.startsWith("studio="))
      requestAnimationFrame(() => document.getElementById(id)?.scrollIntoView({ behavior: "instant" }));
  }, []);
  const handleNavigate = (view: AppView, sectionId?: string) => {
    setActiveView(view);
    if (view === "overview" && sectionId) {
      window.requestAnimationFrame(() => {
        const el = document.getElementById(sectionId);
        el?.scrollIntoView({});
      });
    } else {
      window.scrollTo({ top: 0 });
    }
  };

  if (location.hash.startsWith("#studio=")) return <Studio />;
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
