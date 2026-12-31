import { pageMetadata } from '@/lib/pageMetadata';

export const generateMetadata = pageMetadata('SqlLab');

export default function Layout({ children }) {
    return children;
}
