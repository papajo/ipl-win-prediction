import { Suspense } from "react";
import Game from "@/components/Game";
import Footer from "@/components/Footer";

export default function Home() {
  return (
    <>
      <Suspense fallback={<GameLoading />}>
        <Game />
      </Suspense>
      <Footer />
    </>
  );
}

/** Server-rendered shell shown until the game (which lives only in the browser) mounts. */
function GameLoading() {
  return (
    <div className="wrap">
      <header className="hd">
        <div className="wm">
          <b>beat</b> the model
        </div>
      </header>
      <p className="loading" role="status">
        Setting up 10 chases…
      </p>
    </div>
  );
}
