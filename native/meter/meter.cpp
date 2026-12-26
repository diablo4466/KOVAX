// KOVAX meter: how full the video memory is, how busy the card is and how much of it the game has. It only reads what Windows itself counts, for
// Radeon and GeForce alike, prints one line every five seconds and ends with KOVAX. It never opens, reads or touches the game.
//   meter.exe <seconds> <program name>...
#include <windows.h>
#include <dxgi1_4.h>
#include <pdh.h>
#include <pdhmsg.h>
#include <tlhelp32.h>
#include <cstdio>
#include <cstdlib>
#include <cwchar>
#include <string>
#include <vector>
static std::vector<DWORD> pids(int n, wchar_t** names)
{
    std::vector<DWORD> l; const HANDLE s = CreateToolhelp32Snapshot(TH32CS_SNAPPROCESS, 0); if (s == INVALID_HANDLE_VALUE) return l;
    PROCESSENTRY32W e{}; e.dwSize = sizeof e; for (BOOL ok = Process32FirstW(s, &e); ok; ok = Process32NextW(s, &e)) for (int i = 0; i < n; ++i) if (!_wcsicmp(e.szExeFile, names[i])) l.push_back(e.th32ProcessID);
    CloseHandle(s); return l;
}
// adds up every counter whose name passes. -1: Windows has no such counter
template <class F> static double sum(PDH_HCOUNTER c, F pass)
{
    if (!c) return -1; DWORD size = 0, n = 0; if (PdhGetFormattedCounterArrayW(c, PDH_FMT_DOUBLE | PDH_FMT_NOCAP100, &size, &n, nullptr) != PDH_STATUS(PDH_MORE_DATA) || !size) return -1;
    std::vector<unsigned char> b(size + 4096); size = DWORD(b.size()); auto* l = reinterpret_cast<PDH_FMT_COUNTERVALUE_ITEM_W*>(b.data()); if (PdhGetFormattedCounterArrayW(c, PDH_FMT_DOUBLE | PDH_FMT_NOCAP100, &size, &n, l) != ERROR_SUCCESS) return -1;
    double t = 0; for (DWORD i = 0; i < n; ++i) if (l[i].FmtValue.CStatus == PDH_CSTATUS_VALID_DATA || l[i].FmtValue.CStatus == PDH_CSTATUS_NEW_DATA) if (pass(l[i].szName)) t += l[i].FmtValue.doubleValue; return t;
}
static DWORD WINAPI ends(void*) { char c; DWORD n; const HANDLE in = GetStdHandle(STD_INPUT_HANDLE); while (ReadFile(in, &c, 1, &n, nullptr) && n) {} ExitProcess(0); }          // KOVAX closed: so does this
int wmain(int argc, wchar_t** argv)
{
    const int every = argc > 1 ? std::max(1, _wtoi(argv[1])) : 5; const bool once = argc > 1 && !wcscmp(argv[1], L"0"); if (!once) CreateThread(nullptr, 0, ends, nullptr, 0, nullptr);
    SetPriorityClass(GetCurrentProcess(), BELOW_NORMAL_PRIORITY_CLASS); setvbuf(stdout, nullptr, _IONBF, 0);
    // the real card with the most memory of its own
    IDXGIFactory1* f = nullptr; IDXGIAdapter3* card = nullptr; DXGI_ADAPTER_DESC1 d{}; if (SUCCEEDED(CreateDXGIFactory1(__uuidof(IDXGIFactory1), reinterpret_cast<void**>(&f)))) { IDXGIAdapter1* a = nullptr; for (UINT i = 0; f->EnumAdapters1(i, &a) != DXGI_ERROR_NOT_FOUND; ++i) { DXGI_ADAPTER_DESC1 q{}; a->GetDesc1(&q); if (!(q.Flags & DXGI_ADAPTER_FLAG_SOFTWARE) && (!card || q.DedicatedVideoMemory > d.DedicatedVideoMemory)) { IDXGIAdapter3* c3 = nullptr; if (SUCCEEDED(a->QueryInterface(__uuidof(IDXGIAdapter3), reinterpret_cast<void**>(&c3)))) { if (card) card->Release(); card = c3; d = q; } } a->Release(); } }
    wchar_t luid[64]; swprintf(luid, 64, L"luid_0x%08lX_0x%08lX", static_cast<unsigned long>(d.AdapterLuid.HighPart), static_cast<unsigned long>(d.AdapterLuid.LowPart));
    PDH_HQUERY q = nullptr; PDH_HCOUNTER all = nullptr, mine = nullptr, work = nullptr; if (PdhOpenQueryW(nullptr, 0, &q) == ERROR_SUCCESS) { PdhAddEnglishCounterW(q, L"\\GPU Adapter Memory(*)\\Dedicated Usage", 0, &all); PdhAddEnglishCounterW(q, L"\\GPU Process Memory(*)\\Dedicated Usage", 0, &mine); PdhAddEnglishCounterW(q, L"\\GPU Engine(*)\\Utilization Percentage", 0, &work); PdhCollectQueryData(q); }
    const auto on = [&](const wchar_t* n) { return !card || wcsstr(n, luid) != nullptr; };
    for (;;) {
        Sleep(once ? 1000 : DWORD(every) * 1000); if (q) PdhCollectQueryData(q); const auto l = pids(argc - 2, argv + 2);
        const double used = sum(all, on), busy = sum(work, [&](const wchar_t* n) { return on(n) && wcsstr(n, L"engtype_3D"); }), game = l.empty() ? 0 : sum(mine, [&](const wchar_t* n) { if (!on(n)) return false; for (const auto p : l) { wchar_t k[32]; swprintf(k, 32, L"pid_%lu_", static_cast<unsigned long>(p)); if (!wcsncmp(n, k, wcslen(k))) return true; } return false; });
        const auto mb = [](double v) { return v < 0 ? -1. : v / 1048576; }; printf("{\"total\":%.0f,\"used\":%.0f,\"game\":%.0f,\"busy\":%.0f}\n", card ? double(d.DedicatedVideoMemory) / 1048576 : -1., mb(used), mb(game), busy < 0 ? -1. : std::min(busy, 100.));
        if (once) break;
    }
    return 0;
}
