import type { Metadata } from "next";
import Footer from "@/components/Footer";
import LiveCheck from "@/components/LiveCheck";

export const metadata: Metadata = {
  title: "Live Check · IPL Beat the Model",
  description: "Plug in any live IPL second-innings chase to see the model's win probability in real time.",
};

export default function LivePage() {
  return (
    <>
      <LiveCheck />
      <Footer />
    </>
  );
}
