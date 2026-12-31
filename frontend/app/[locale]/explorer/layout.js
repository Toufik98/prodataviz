import { pageMetadata } from '@/lib/pageMetadata';

export const generateMetadata = pageMetadata('Explorer');

export default function Layout({ children }) {
    return children;
}
