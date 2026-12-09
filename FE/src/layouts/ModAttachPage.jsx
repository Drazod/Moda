import { useEffect } from 'react';
import { Link } from 'react-router-dom';
import { FiArrowUpRight, FiGrid, FiLink, FiMessageCircle, FiRepeat, FiShoppingBag, FiUsers } from 'react-icons/fi';
import { IoGlassesOutline, IoShirtOutline, IoFootstepsOutline } from 'react-icons/io5';
import SideNav from '../components/SideNav';

const destinations = [
  { icon: FiUsers, label: 'Find friends', path: '/modattach/friends', description: 'Find people and connect over shared styles.' },
  { icon: FiMessageCircle, label: 'Open messages', path: '/modattach/chat', description: 'Chat, send outfit photos and swap product finds.' },
  { icon: FiGrid, label: 'Browse marketplace', path: '/modattach/marketplace', description: 'Discover pieces ready for a second life.' },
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
      <main className="modattach-intro relative isolate min-w-0 flex-1 overflow-hidden p-2 sm:p-8 lg:p-12">
        <div aria-hidden="true" className="pointer-events-none absolute inset-0 -z-10 overflow-hidden text-[#78664c] opacity-20">
          <IoShirtOutline className="absolute -left-5 top-10 h-32 w-32 -rotate-12" />
          <IoGlassesOutline className="absolute -right-4 top-[28%] h-40 w-40 rotate-12" />
          <IoFootstepsOutline className="absolute bottom-4 left-[20%] h-28 w-28 -rotate-12" />
          <IoShirtOutline className="absolute -bottom-10 right-[5%] h-44 w-44 rotate-12" />
          <span className="absolute left-[18%] top-[8%] h-12 w-28 -rotate-12 rounded-[50%] border-t-2 border-current" />
          <span className="modattach-stitch-dots absolute bottom-[8%] left-[45%] h-16 w-28 rotate-6" />
          <span className="absolute bottom-[23%] right-[-1rem] h-16 w-36 rotate-12 rounded-[50%] border-b-2 border-dashed border-current" />
          <FiShoppingBag className="absolute right-[12%] top-[6%] h-20 w-20 rotate-12" />
          <FiRepeat className="absolute bottom-[15%] right-[18%] h-16 w-16 -rotate-12" />
          <FiLink className="absolute left-[12%] top-[48%] h-14 w-14 -rotate-12" />
        </div>
        <h1 className="modattach-wordmark modattach-intro-title mx-auto mb-6 max-w-4xl text-center leading-none sm:mb-10">ModAttach</h1>
        <section className="modattach-hero mx-auto max-w-4xl rounded-3xl border border-[#d9ccb3] bg-[#e6dac4]/80 px-3 py-8 sm:px-10">
          <h2 className="text-center text-xl font-semibold sm:text-2xl">Make fashion more social</h2>
          <p className="mx-auto mt-3 max-w-lg text-center text-base">Connect with friends, share your finds and give fashion a second life.</p>
          <div className="mt-8 grid gap-3 min-[1000px]:grid-cols-3">
            {destinations.map(({ icon: Icon, label, path, description }) => (
              <Link key={path} to={path}
                className="flex items-center gap-2 rounded-2xl border border-[#d9ccb3] bg-[#faf5ea] p-2 text-sm sm:gap-3 sm:p-4 font-medium hover:bg-white">
                <Icon aria-hidden="true" className="shrink-0" /> <span className="min-w-0 break-words">
                  <span className="block font-semibold">{label}</span>
                  <span className="mt-1 block text-xs font-normal leading-relaxed text-[#686050]">{description}</span>
                </span>
                <FiArrowUpRight aria-hidden="true" className="ml-auto hidden shrink-0 sm:block" />
              </Link>
            ))}
          </div>
        </section>
      </main>
    </div>
  );
}
