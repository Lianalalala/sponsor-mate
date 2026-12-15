import type { ReactNode, SVGProps } from "react";

// 線條圖示（16px，跟著文字顏色）；不另外安裝圖示套件。
// 部分造型參考 Lucide（ISC 授權）。
type IconProps = Omit<SVGProps<SVGSVGElement>, "children"> & { size?: number };

function make(paths: ReactNode, viewBox = "0 0 16 16", strokeWidth = 1.4) {
  function Icon({ size = 16, ...rest }: IconProps) {
    return (
      <svg
        viewBox={viewBox}
        width={size}
        height={size}
        fill="none"
        stroke="currentColor"
        strokeWidth={strokeWidth}
        strokeLinecap="round"
        strokeLinejoin="round"
        aria-hidden="true"
        focusable="false"
        {...rest}
      >
        {paths}
      </svg>
    );
  }
  return Icon;
}

export const IconHome = make(<><path d="M2.5 7.2 8 2.8l5.5 4.4" /><path d="M4 6.2V13h8V6.2" /></>);
export const IconTasks = make(<><rect x="2.5" y="2.5" width="11" height="11" rx="2" /><path d="m5.5 8 1.8 1.8L10.8 6" /></>);
export const IconMail = make(<><rect x="2" y="3.5" width="12" height="9" rx="1.5" /><path d="m2.5 4.5 5.5 4 5.5-4" /></>);
export const IconEvent = make(<><rect x="2.5" y="3.5" width="11" height="10" rx="1.5" /><path d="M2.5 6.5h11M5.5 2v3M10.5 2v3" /></>);
export const IconVendor = make(<><path d="M2.5 13.5V5.5l5.5-3 5.5 3v8" /><path d="M6 13.5v-4h4v4" /></>);
export const IconRecord = make(<><path d="M4 2.5h6l2.5 2.5v8.5H4z" /><path d="M6.5 8h4M6.5 10.5h4" /></>);
export const IconImport = make(<><path d="M8 2.5v7M5 6.5l3 3 3-3" /><path d="M2.5 11v2.5h11V11" /></>);
export const IconMembers = make(<><circle cx="6" cy="5.5" r="2.2" /><path d="M2 13c.4-2.2 2-3.5 4-3.5s3.6 1.3 4 3.5" /><path d="M10.5 3.6a2 2 0 0 1 0 3.8M12 9.8c1 .5 1.7 1.6 2 3.2" /></>);
export const IconSettings = make(
  <>
    <path d="M12.22 2h-.44a2 2 0 0 0-2 2v.18a2 2 0 0 1-1 1.73l-.43.25a2 2 0 0 1-2 0l-.15-.08a2 2 0 0 0-2.73.73l-.22.38a2 2 0 0 0 .73 2.73l.15.1a2 2 0 0 1 1 1.72v.51a2 2 0 0 1-1 1.74l-.15.09a2 2 0 0 0-.73 2.73l.22.38a2 2 0 0 0 2.73.73l.15-.08a2 2 0 0 1 2 0l.43.25a2 2 0 0 1 1 1.73V20a2 2 0 0 0 2 2h.44a2 2 0 0 0 2-2v-.18a2 2 0 0 1 1-1.73l.43-.25a2 2 0 0 1 2 0l.15.08a2 2 0 0 0 2.73-.73l.22-.39a2 2 0 0 0-.73-2.73l-.15-.08a2 2 0 0 1-1-1.74v-.5a2 2 0 0 1 1-1.74l.15-.09a2 2 0 0 0 .73-2.73l-.22-.38a2 2 0 0 0-2.73-.73l-.15.08a2 2 0 0 1-2 0l-.43-.25a2 2 0 0 1-1-1.73V4a2 2 0 0 0-2-2z" />
    <circle cx="12" cy="12" r="3" />
  </>,
  "0 0 24 24",
  2,
);
export const IconSearch = make(<><circle cx="7" cy="7" r="4.5" /><path d="m10.5 10.5 3 3" /></>);
export const IconChevronDown = make(<path d="m4 6 4 4 4-4" />);
export const IconChevronRight = make(<path d="m6 4 4 4-4 4" />);
export const IconChevronLeft = make(<path d="m10 4-4 4 4 4" />);
export const IconClose = make(<path d="m4 4 8 8M12 4l-8 8" />);
export const IconCheck = make(<path d="m3.5 8.5 3 3 6-7" />);
export const IconPlus = make(<path d="M8 3v10M3 8h10" />);
export const IconMinus = make(<path d="M3 8h10" />);
export const IconSparkle = make(<path d="M8 2.5 9.3 6.7 13.5 8 9.3 9.3 8 13.5 6.7 9.3 2.5 8l4.2-1.3z" />);
export const IconSend = make(<><path d="M14 2 7 9" /><path d="M14 2 9.5 14 7 9 2 6.5z" /></>);
export const IconUpload = make(<><path d="M8 10V2.5M5 5.5l3-3 3 3" /><path d="M2.5 11v2.5h11V11" /></>);
export const IconFile = make(<><path d="M4 2h5.5L12.5 5v9H4z" /><path d="M9.5 2v3h3" /></>);
export const IconInfo = make(<><circle cx="8" cy="8" r="6" /><path d="M8 7.2V11M8 5h.01" /></>);
export const IconAlert = make(<><path d="M8 2.5 14 13H2z" /><path d="M8 6.5v3M8 11.3h.01" /></>);
export const IconLogout = make(<><path d="M6 13.5H3.5v-11H6" /><path d="M10 11l3-3-3-3M13 8H6" /></>);
export const IconUser = make(<><circle cx="8" cy="5.5" r="2.5" /><path d="M3 13.5c.5-2.5 2.5-4 5-4s4.5 1.5 5 4" /></>);
export const IconDots = make(<><circle cx="3.5" cy="8" r=".6" /><circle cx="8" cy="8" r=".6" /><circle cx="12.5" cy="8" r=".6" /></>, "0 0 16 16", 1.8);
export const IconFilter = make(<path d="M2.5 3.5h11L9.5 8.5V13l-3-1.5v-3z" />);
export const IconArrowRight = make(<path d="M3 8h10M9 4l4 4-4 4" />);
export const IconArrowLeft = make(<path d="M13 8H3M7 4 3 8l4 4" />);
export const IconRefresh = make(<><path d="M13 3v3.5H9.5" /><path d="M12.6 6.5A5 5 0 1 0 13 9" /></>);
export const IconTrash = make(<><path d="M3 4.5h10M6.5 4.5V3h3v1.5" /><path d="M4.5 4.5l.6 9h5.8l.6-9" /></>);
export const IconEdit = make(<><path d="M10.5 2.5 13.5 5.5 6 13H3v-3z" /></>);
export const IconClock = make(<><circle cx="8" cy="8" r="5.5" /><path d="M8 5v3.2l2 1.3" /></>);
export const IconShield = make(<><path d="M8 2 13 4v4c0 3-2.2 5-5 6-2.8-1-5-3-5-6V4z" /><path d="m6 8 1.5 1.5L10.5 6.5" /></>);
export const IconDrive = make(<><path d="M5.5 2.5h5l3.5 6-2.5 4.5h-7L2 8.5z" /><path d="M5.5 2.5 9 8.5h5M2 8.5h7l-2.5 4.5" /></>);
export const IconUsers = IconMembers;
export const IconCommand = make(<path d="M5.5 5.5h5v5h-5zM5.5 5.5V4a1.5 1.5 0 1 0-1.5 1.5zM10.5 5.5H12A1.5 1.5 0 1 0 10.5 4zM10.5 10.5V12a1.5 1.5 0 1 0 1.5-1.5zM5.5 10.5H4A1.5 1.5 0 1 0 5.5 12z" />);
