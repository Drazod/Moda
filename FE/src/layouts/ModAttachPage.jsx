import { useEffect } from 'react';
import { Link } from 'react-router-dom';
import { FiArrowUpRight, FiGrid, FiMessageCircle, FiUsers } from 'react-icons/fi';
import SideNav from '../components/SideNav';

const destinations = [
  { icon: FiUsers, label: 'Find friends', path: '/modattach/friends' },
  { icon: FiMessageCircle, label: 'Open messages', path: '/modattach/chat' },
  { icon: FiGrid, label: 'Browse marketplace', path: '/modattach/marketplace' },
];

export default function ModAttachPage() {
  useEffect(() => {
    const previousTitle = document.title;
    document.title = 'ModAttach | Moda';
    return () => { document.title = previousTitle; };
  }, []);

  return (
    <div className="flex min-h-screen bg-[#f5f1e8] font-Jsans text-[#434237]">
      <SideNav />
      <main className="min-w-0 flex-1 p-4 sm:p-8 lg:p-12">
        <section className="mx-auto max-w-4xl rounded-3xl border border-[#d9ccb3] bg-[#e6dac4] px-5 py-10 sm:px-10">
          <h1 className="text-4xl font-semibold sm:text-6xl">ModAttach</h1>
          <p className="mt-4 max-w-md text-lg">Connect with friends, share your finds and give fashion a second life.</p>
          <div className="mt-8 grid gap-3 md:grid-cols-3">
            {destinations.map(({ icon: Icon, label, path }) => (
              <Link key={path} to={path}
                className="flex items-center gap-3 rounded-2xl border border-[#d9ccb3] bg-[#faf5ea] p-4 text-sm font-medium hover:bg-white">
                <Icon aria-hidden="true" className="shrink-0" /> {label}
                <FiArrowUpRight aria-hidden="true" className="ml-auto shrink-0" />
              </Link>
            ))}
          </div>
        </section>
      </main>
    </div>
  );
}
