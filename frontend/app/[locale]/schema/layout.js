import { pageMetadata } from '@/lib/pageMetadata';

export const generateMetadata = pageMetadata('Schema');

export default function Layout({ children }) {
    return children;
}
