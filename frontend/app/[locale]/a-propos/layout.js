import { pageMetadata } from '@/lib/pageMetadata';

export const generateMetadata = pageMetadata('About');

export default function Layout({ children }) {
    return children;
}
