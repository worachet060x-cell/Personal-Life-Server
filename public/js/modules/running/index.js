// โมดูล Running: ลงทะเบียนหน้าและเมนูของแอปนี้
import { showRunningDashboard } from './dashboard.js';
import { showRunningUpload } from './upload.js';

export default {
  id: 'running',
  title: 'Running',
  icon: 'footprints',
  description: 'ระยะวิ่ง pace heart rate และพัฒนาการ',
  pages: {
    running: { title: 'Running Dashboard', section: 'running-page', icon: 'footprints', load: () => showRunningDashboard() },
    'running-upload': { title: 'อัปโหลดกิจกรรม', section: 'running-upload-page', icon: 'upload', load: () => showRunningUpload() },
  },
};
