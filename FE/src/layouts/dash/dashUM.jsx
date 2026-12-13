import { useAdminList } from '../../components/dash/dashHeader';
import React, { useState } from 'react';
import { FaChevronDown } from 'react-icons/fa';
import DashUMTable from '../../components/dash/dashUM/dashUMTable';
import DashUMEditPopup from '../../components/dash/dashUM/dashUMEditPopup';

const DashUM_Main = () => {
  // state - popup open/close
  const [revision, setRevision] = useState(0);
  const refreshLists = () => setRevision(n => n + 1);
  const [isPopupOpen, setIsPopupOpen] = useState(false);
  // state - edit user
  const [selectedUser, setSelectedUser] = useState(null);

  // filter/sort state
  const [filterDays, setFilterDays] = useState(0);
  const { asc, change } = useAdminList();
  const sortOrder = asc ? 'asc' : 'desc';
  const setSortOrder = order => change('sort', order === 'asc' ? 'asc' : '');
  const [filterStatus, setFilterStatus] = useState('all');

  // open popup
  const handleEditUser = (user) => {
    setSelectedUser(user);
    setIsPopupOpen(true);
  };

  // close popup
  const handleClosePopup = () => {
    setIsPopupOpen(false);
    setSelectedUser(null);
  };

  return (
    <>
      <div className="flex items-center justify-between mb-4">
        <h2 className="text-2xl font-semibold">User manage</h2>
        <div className="flex items-center space-x-4">
            <button className="bg-white px-4 py-2 rounded-full shadow-sm flex items-center text-sm" onClick={() => setFilterDays(days => days ? 0 : 30)}>
                {filterDays ? "Last 30 days" : "All time"} <FaChevronDown className="ml-2 text-xs" />
            </button>
            <button className="bg-white px-4 py-2 rounded-full shadow-sm flex items-center text-sm" onClick={() => setSortOrder(sortOrder === 'asc' ? 'desc' : 'asc')}>
                {sortOrder === 'asc' ? 'Ascending' : 'Descending'} <FaChevronDown className="ml-2 text-xs" />
            </button>
            <button className="bg-white px-4 py-2 rounded-full shadow-sm flex items-center text-sm" onClick={() => setFilterStatus(filterStatus === 'all' ? 'verified' : 'all')}>
                Status <FaChevronDown className="ml-2 text-xs" />
            </button>
        </div>
      </div>
      
      {/* Component table */}
      <DashUMTable key={revision}
        onEditUser={handleEditUser}
        filterDays={filterDays}
        sortOrder={sortOrder}
        filterStatus={filterStatus}
      />

      {/* Render component popup */}
      {isPopupOpen && <DashUMEditPopup onSaved={refreshLists} user={selectedUser} onClose={handleClosePopup} />}
    </>
  );
};

export default DashUM_Main;