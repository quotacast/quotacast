// Cấu hình: một file duy nhất trong kho (mặc định ~/.token-forecast/cau-hinh.json).
import path from 'node:path';
import { readJson } from './store.ts';

export interface Config {
  /** Ngôn ngữ thông báo. */
  ngon_ngu: 'vi' | 'en';
  /** Hỏi lại khi cận trên dự báo vượt phần này của hạn mức còn lại. */
  nguong_lenh_lon: number;
  /** Báo "pin yếu" khi phần còn lại (%) xuống tới các mức này. */
  muc_pin: number[];
  /** Việc phình: đã tiêu vượt cận trên thêm ít nhất chừng này điểm % hạn mức... */
  phinh_diem: number;
  /** ...và (khi chưa quy đổi được %) vượt cận trên thêm ít nhất tỷ lệ này. */
  phinh_ty_le: number;
  /** "Đừng hỏi tôi": chỉ báo, không bao giờ chặn lệnh. */
  dung_hoi_toi: boolean;
  /** Gửi lại đúng lệnh bị chặn trong khoảng này thì coi là đồng ý. */
  gui_lai_trong_phut: number;
  /** Nhắc gắn nhãn khi lệnh trước thiếu dòng tạm, và sau mỗi lần compact. */
  nhac_nhan: boolean;
  /** Kiểu cũ: nhắc ở mọi lệnh. */
  nhac_moi_lenh: boolean;
  /** Thiếu nhãn tạm thì yêu cầu bổ sung (tối đa 1 lần). Tốn thêm một bước đọc lại ngữ cảnh. */
  bo_sung_nhan: boolean;
  /** Nhóm nhãn cần chừng này lệnh mới được dự báo riêng. */
  nhom_toi_thieu: number;
  /** Số liệu không nội dung để cải tiến công cụ. Hiện CHƯA gửi gì lên mạng. */
  telemetry: boolean;
  /** Lưu chữ tự do trên máy: tên phiên, recap, mô tả agent ghi. */
  luu_chu: boolean;
}

export const DEFAULTS: Config = {
  ngon_ngu: 'vi', nguong_lenh_lon: 0.25, muc_pin: [20, 10], phinh_diem: 3, phinh_ty_le: 0.25,
  dung_hoi_toi: false, gui_lai_trong_phut: 60, nhac_nhan: true, nhac_moi_lenh: false, bo_sung_nhan: false, nhom_toi_thieu: 20,
  telemetry: true, luu_chu: true,
};

export const configFile = (store: string) => path.join(store, 'cau-hinh.json');

/** Giá trị sai kiểu hoặc không hợp lệ thì dùng mặc định. */
export function clean(raw: unknown): Config {
  const r = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
  const out: Config = { ...DEFAULTS };
  const positive = ['nguong_lenh_lon', 'phinh_diem', 'phinh_ty_le', 'gui_lai_trong_phut', 'nhom_toi_thieu'] as const;
  for (const k of positive) if (typeof r[k] === 'number' && (r[k] as number) > 0) out[k] = r[k] as number;
  for (const k of ['dung_hoi_toi', 'nhac_nhan', 'nhac_moi_lenh', 'bo_sung_nhan', 'telemetry', 'luu_chu'] as const) if (typeof r[k] === 'boolean') out[k] = r[k] as boolean;
  if (r.ngon_ngu === 'vi' || r.ngon_ngu === 'en') out.ngon_ngu = r.ngon_ngu;
  if (Array.isArray(r.muc_pin) && r.muc_pin.every((v) => typeof v === 'number' && v > 0 && v < 100)) out.muc_pin = r.muc_pin as number[];
  return out;
}

export const readConfig = async (store: string) => clean(await readJson(configFile(store), {}));
