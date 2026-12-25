/**
 * The web app's one icon set (lucide-react). Import icons from here, not from "lucide-react" directly.
 *
 * Why the cast: this monorepo installs React 19 types at the root (mobile app) and React 18 types for apps/web, and
 * lucide-react's declarations resolve the root copy. At runtime Next's App Router gives every module its own bundled
 * React, so the components are plain React 18 components; the cast only re-types them against apps/web's React.
 */
import type { SVGProps } from "react";
import * as Lucide from "lucide-react";

export interface IconProps extends SVGProps<SVGSVGElement> {
  size?: number | string;
  strokeWidth?: number | string;
  absoluteStrokeWidth?: boolean;
}
export type Icon = (props: IconProps) => JSX.Element;

const icon = (component: unknown) => component as Icon;

export const AlertTriangle = icon(Lucide.AlertTriangle);
export const CheckCircle2 = icon(Lucide.CheckCircle2);
export const Info = icon(Lucide.Info);
export const XCircle = icon(Lucide.XCircle);
export const Inbox = icon(Lucide.Inbox);
export const LayoutDashboard = icon(Lucide.LayoutDashboard);
export const ScanLine = icon(Lucide.ScanLine);
export const History = icon(Lucide.History);
export const Users = icon(Lucide.Users);
export const Phone = icon(Lucide.Phone);
export const UserPlus = icon(Lucide.UserPlus);
export const IdCard = icon(Lucide.IdCard);
export const CalendarClock = icon(Lucide.CalendarClock);
export const TrendingUp = icon(Lucide.TrendingUp);
export const Dumbbell = icon(Lucide.Dumbbell);
export const Briefcase = icon(Lucide.Briefcase);
export const BarChart3 = icon(Lucide.BarChart3);
export const Receipt = icon(Lucide.Receipt);
export const Wallet = icon(Lucide.Wallet);
export const CalendarDays = icon(Lucide.CalendarDays);
export const Target = icon(Lucide.Target);
export const UserCog = icon(Lucide.UserCog);
export const ScrollText = icon(Lucide.ScrollText);
export const ShieldCheck = icon(Lucide.ShieldCheck);
export const Shield = icon(Lucide.Shield);
export const UserCircle = icon(Lucide.UserCircle);
export const Search = icon(Lucide.Search);
export const Bell = icon(Lucide.Bell);
export const ChevronDown = icon(Lucide.ChevronDown);
export const ChevronRight = icon(Lucide.ChevronRight);
export const ChevronLeft = icon(Lucide.ChevronLeft);
export const PanelLeftClose = icon(Lucide.PanelLeftClose);
export const PanelLeftOpen = icon(Lucide.PanelLeftOpen);
export const LogOut = icon(Lucide.LogOut);
export const Building2 = icon(Lucide.Building2);
export const Plus = icon(Lucide.Plus);
export const Download = icon(Lucide.Download);
export const Filter = icon(Lucide.Filter);
export const MoreHorizontal = icon(Lucide.MoreHorizontal);
export const Eye = icon(Lucide.Eye);
export const ExternalLink = icon(Lucide.ExternalLink);
export const Check = icon(Lucide.Check);
export const X = icon(Lucide.X);
export const Paperclip = icon(Lucide.Paperclip);
export const ArrowUpRight = icon(Lucide.ArrowUpRight);
export const ArrowDownRight = icon(Lucide.ArrowDownRight);
export const Clock = icon(Lucide.Clock);
export const Banknote = icon(Lucide.Banknote);
export const Smartphone = icon(Lucide.Smartphone);
export const Landmark = icon(Lucide.Landmark);
export const FileText = icon(Lucide.FileText);
export const SlidersHorizontal = icon(Lucide.SlidersHorizontal);
export const Menu = icon(Lucide.Menu);
export const CornerDownLeft = icon(Lucide.CornerDownLeft);
export const Ban = icon(Lucide.Ban);
export const Hourglass = icon(Lucide.Hourglass);
export const PieChart = icon(Lucide.PieChart);
export const Tags = icon(Lucide.Tags);
export const FileSpreadsheet = icon(Lucide.FileSpreadsheet);
export const ArrowLeft = icon(Lucide.ArrowLeft);
export const Percent = icon(Lucide.Percent);
export const Flame = icon(Lucide.Flame);
export const MessageCircle = icon(Lucide.MessageCircle);
export const PhoneCall = icon(Lucide.PhoneCall);
export const UserCheck = icon(Lucide.UserCheck);
export const Activity = icon(Lucide.Activity);
export const Coins = icon(Lucide.Coins);
export const CircleOff = icon(Lucide.CircleOff);
export const BadgePercent = icon(Lucide.BadgePercent);
export const Sparkles = icon(Lucide.Sparkles);
export const UserX = icon(Lucide.UserX);
export const Repeat = icon(Lucide.Repeat);
export const ClipboardList = icon(Lucide.ClipboardList);
export const Award = icon(Lucide.Award);
export const Wifi = icon(Lucide.Wifi);
export const WifiOff = icon(Lucide.WifiOff);
export const RefreshCw = icon(Lucide.RefreshCw);
export const MonitorSmartphone = icon(Lucide.MonitorSmartphone);
export const Lock = icon(Lucide.Lock);
export const ArrowRightLeft = icon(Lucide.ArrowRightLeft);
export const Mic = icon(Lucide.Mic);
export const MicOff = icon(Lucide.MicOff);
export const Square = icon(Lucide.Square);
export const Home = icon(Lucide.House ?? Lucide.Home);
export const Trophy = icon(Lucide.Trophy);
export const UserRound = icon(Lucide.UserRound);
