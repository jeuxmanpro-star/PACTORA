import { notFound } from "next/navigation";
import MotionLab from "./motion-lab";

export const metadata = { title: "Motion Lab" };

export default function MotionLabPage() {
  if (process.env.MOTION_LAB !== "1") notFound();
  return <MotionLab />;
}
