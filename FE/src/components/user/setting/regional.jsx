import React, { useEffect, useState } from 'react';
import { FiGlobe, FiMapPin, FiClock } from 'react-icons/fi';

export default function RegionalSettings() {
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    const refresh = () => setNow(new Date());
    const timer = setInterval(refresh, 1000);
    document.addEventListener('visibilitychange', refresh);
    return () => {
      clearInterval(timer);
      document.removeEventListener('visibilitychange', refresh);
    };
  }, []);
  const date = new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Ho_Chi_Minh', day: '2-digit', month: '2-digit', year: 'numeric' }).format(now);
  const time = new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Ho_Chi_Minh', hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23' }).format(now);
  return (
    <div className="settings-panel">
      <h2 className="text-3xl font-semibold mb-8">Language & Regional</h2>
      <div className="regional-options">
        <section>
          <h3><FiGlobe color="#54766b" />Display Language</h3>
          <label htmlFor="display-language">Website language</label>
          <select id="display-language" defaultValue="en">
            <option value="en">English</option>
            <option value="vi" disabled>Tiếng Việt — coming soon</option>
          </select>
          <p>English is currently available. Vietnamese will be available when translation across the website is complete.</p>
        </section>
        <section>
          <h3><FiMapPin color="#8772a5" />Region & Currency</h3>
          <dl><div><dt>Region</dt><dd>Vietnam</dd></div><div><dt>Currency</dt><dd>VND - Vietnam Dong</dd></div></dl>
          <p>Orders and payments are processed in VND.</p>
        </section>
        <section>
          <h3><FiClock color="#947044" />Date & Time</h3>
          <dl>
            <div><dt>Time Zone</dt><dd>GMT +7</dd></div>
            <div><dt>Date</dt><dd><time dateTime={date.split('/').reverse().join('-')}>{date}</time></dd></div>
            <div><dt>Time</dt><dd><time dateTime={now.toISOString()}>{time}</time></dd></div>
          </dl>
          <p>Vietnam time, updated every second using your device clock.</p>
        </section>
      </div>
    </div>
  );
}
