import DashboardClient from './DashboardClient';
import { pageMetadata } from '@/lib/pageMetadata';

export const generateMetadata = pageMetadata('Dashboard');

export default function Dashboard() {
  return <DashboardClient />;
}
