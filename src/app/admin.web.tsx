import { renderAdminItem, renderAdminList } from '../components/admin/adminPanes';
import AdminScreen from '../screens/AdminScreen';

/** The browser's admin area (#56); `admin.tsx` is the phone's redirect, and the pair is required. */
export default function AdminRoute() {
  return <AdminScreen renderList={renderAdminList} renderItem={renderAdminItem} />;
}
