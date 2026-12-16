import DaymarkWorkspace from "@/components/daymark/workspace";

export default function Home() {
  return <DaymarkWorkspace mode="local" cloudAvailable={Boolean(process.env.API_BASE_URL)} />;
}
