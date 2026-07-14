/**
 * reports.js — PDF / Excel / CSV Export
 * GCUF AI Attendance System
 * Requires: jsPDF + jsPDF-AutoTable + SheetJS (CDN)
 */

/**
 * Export attendance data as PDF
 * @param {Array} reportData - [{name, roll, dept, sem, present, absent, percentage, status}]
 * @param {string} reportTitle
 */
function exportPDF(reportData, reportTitle = 'Attendance Report') {
  const { jsPDF } = window.jspdf;
  const doc = new jsPDF({ orientation: 'landscape', unit: 'mm', format: 'a4' });

  // Header background
  doc.setFillColor(122, 12, 46);
  doc.rect(0, 0, 297, 28, 'F');

  // Title
  doc.setTextColor(255, 255, 255);
  doc.setFontSize(16);
  doc.setFont('helvetica', 'bold');
  doc.text('GCUF — AI Attendance System', 14, 11);
  doc.setFontSize(10);
  doc.setFont('helvetica', 'normal');
  doc.text(reportTitle, 14, 19);
  doc.text(`Generated: ${new Date().toLocaleString()}`, 200, 19, { align: 'right' });

  // Stats row
  const total   = reportData.length;
  const eligible = reportData.filter(r => r.status === 'Eligible').length;
  const avgPct  = total > 0 ? Math.round(reportData.reduce((a, r) => a + r.percentage, 0) / total) : 0;

  doc.setFillColor(245, 245, 245);
  doc.rect(0, 28, 297, 14, 'F');
  doc.setTextColor(50, 50, 50);
  doc.setFontSize(9);
  doc.setFont('helvetica', 'bold');
  doc.text(`Total Students: ${total}`, 14, 37);
  doc.text(`Eligible: ${eligible}`, 80, 37);
  doc.text(`Short Attendance: ${total - eligible}`, 140, 37);
  doc.text(`Average Attendance: ${avgPct}%`, 210, 37);

  // Table
  const tableData = reportData.map((r, i) => [
    i + 1,
    r.name,
    r.roll,
    r.dept || '—',
    r.sem  || '—',
    r.present,
    r.absent,
    r.percentage + '%',
    r.status
  ]);

  doc.autoTable({
    startY: 44,
    head: [['#', 'Student Name', 'Roll No', 'Department', 'Semester', 'Present', 'Absent', 'Attendance %', 'Status']],
    body: tableData,
    theme: 'grid',
    headStyles: {
      fillColor: [122, 12, 46],
      textColor: 255,
      fontStyle: 'bold',
      fontSize: 9
    },
    bodyStyles: { fontSize: 8.5 },
    alternateRowStyles: { fillColor: [250, 250, 250] },
    columnStyles: {
      0: { cellWidth: 8,  halign: 'center' },
      1: { cellWidth: 45 },
      2: { cellWidth: 28 },
      3: { cellWidth: 38 },
      4: { cellWidth: 22, halign: 'center' },
      5: { cellWidth: 18, halign: 'center' },
      6: { cellWidth: 18, halign: 'center' },
      7: { cellWidth: 22, halign: 'center' },
      8: { cellWidth: 28, halign: 'center' }
    },
    didParseCell: (data) => {
      if (data.column.index === 8 && data.section === 'body') {
        if (data.cell.text[0] === 'Eligible') {
          data.cell.styles.textColor = [22, 163, 74];
          data.cell.styles.fontStyle = 'bold';
        } else {
          data.cell.styles.textColor = [220, 38, 38];
          data.cell.styles.fontStyle = 'bold';
        }
      }
    },
    didDrawPage: (data) => {
      // Footer
      const pageCount = doc.internal.getNumberOfPages();
      doc.setFontSize(8);
      doc.setTextColor(150);
      doc.text(
        `GCUF AI Attendance System | Page ${data.pageNumber} of ${pageCount}`,
        doc.internal.pageSize.width / 2,
        doc.internal.pageSize.height - 8,
        { align: 'center' }
      );
    }
  });

  const filename = `GCUF_Attendance_${new Date().toISOString().slice(0,10)}.pdf`;
  doc.save(filename);
  showToast('PDF exported successfully!', 'success');
}

/**
 * Export attendance data as Excel (.xlsx)
 * @param {Array} reportData
 * @param {string} sheetName
 */
function exportExcel(reportData, sheetName = 'Attendance') {
  const headers = ['#', 'Student Name', 'Roll No', 'Department', 'Semester', 'Present Days', 'Absent Days', 'Attendance %', 'Status'];
  const rows = reportData.map((r, i) => [
    i + 1, r.name, r.roll, r.dept || '', r.sem || '',
    r.present, r.absent, r.percentage + '%', r.status
  ]);

  const ws = XLSX.utils.aoa_to_sheet([headers, ...rows]);

  // Column widths
  ws['!cols'] = [
    { wch: 5 }, { wch: 30 }, { wch: 20 }, { wch: 25 },
    { wch: 12 }, { wch: 14 }, { wch: 14 }, { wch: 14 }, { wch: 20 }
  ];

  // Style header row (basic - SheetJS CE doesn't support full styling)
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, sheetName);

  // Add summary sheet
  const summaryData = [
    ['GCUF AI Attendance System'],
    ['Report Generated:', new Date().toLocaleString()],
    [],
    ['Summary'],
    ['Total Students', reportData.length],
    ['Eligible Students', reportData.filter(r => r.status === 'Eligible').length],
    ['Short Attendance', reportData.filter(r => r.status !== 'Eligible').length],
    ['Average Attendance %', reportData.length > 0
      ? Math.round(reportData.reduce((a, r) => a + r.percentage, 0) / reportData.length) + '%'
      : '0%']
  ];
  const ws2 = XLSX.utils.aoa_to_sheet(summaryData);
  ws2['!cols'] = [{ wch: 25 }, { wch: 20 }];
  XLSX.utils.book_append_sheet(wb, ws2, 'Summary');

  const filename = `GCUF_Attendance_${new Date().toISOString().slice(0,10)}.xlsx`;
  XLSX.writeFile(wb, filename);
  showToast('Excel file exported!', 'success');
}

/**
 * Export attendance data as CSV
 * @param {Array} reportData
 * @param {string} baseFilename
 */
function exportCSV(reportData, baseFilename = 'GCUF_Attendance') {
  const headers = ['Name', 'Roll No', 'Department', 'Semester', 'Present', 'Absent', 'Percentage', 'Status'];
  const rows = reportData.map(r => [
    `"${(r.name || '').replace(/"/g, '""')}"`,
    `"${r.roll || ''}"`,
    `"${r.dept || ''}"`,
    `"${r.sem  || ''}"`,
    r.present,
    r.absent,
    r.percentage + '%',
    `"${r.status || ''}"`
  ]);

  const csv = [headers.join(','), ...rows.map(r => r.join(','))].join('\n');
  const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
  const url  = URL.createObjectURL(blob);
  const a    = document.createElement('a');
  a.href = url;
  a.download = `${baseFilename}_${new Date().toISOString().slice(0,10)}.csv`;
  a.click();
  URL.revokeObjectURL(url);
  showToast('CSV exported!', 'success');
}

/**
 * Generate and export a daily attendance report as PDF
 * @param {string} date - YYYY-MM-DD
 */
async function generateDailyReport(date) {
  try {
    showToast('Generating daily report...', 'info');
    const adminUid = window.currentUser ? window.currentUser.uid : null;
    const [students, attendance] = await Promise.all([
      dbGetStudents(adminUid),
      dbGetAttendanceByDate(adminUid, date)
    ]);
    const presentIds = new Set(attendance.map(a => a.studentId));
    const reportData = students.map(s => ({
      name: s.name, roll: s.roll, dept: s.dept, sem: s.sem,
      present: presentIds.has(s.id) ? 1 : 0,
      absent:  presentIds.has(s.id) ? 0 : 1,
      percentage: presentIds.has(s.id) ? 100 : 0,
      status: presentIds.has(s.id) ? 'Eligible' : 'Short Attendance'
    }));
    exportPDF(reportData, `Daily Attendance Report — ${date}`);
  } catch (e) {
    showToast('Failed to generate report: ' + e.message, 'error');
  }
}

/**
 * Generate and export a student's personal report as PDF
 * @param {string} studentId
 * @param {string} studentName
 */
async function generateStudentReport(studentId, studentName) {
  try {
    showToast('Generating student report...', 'info');
    const attendance = await dbGetStudentAttendance(studentId);
    const present = attendance.length;
    const total   = Math.max(present, 30);
    const pct     = Math.round(present / total * 100);
    const reportData = [{
      name: studentName, roll: '', dept: '', sem: '',
      present, absent: total - present, percentage: pct,
      status: pct >= 75 ? 'Eligible' : 'Short Attendance'
    }];
    exportPDF(reportData, `Personal Attendance Report — ${studentName}`);
  } catch (e) {
    showToast('Failed to generate report: ' + e.message, 'error');
  }
}

// Exports
window.exportPDF              = exportPDF;
window.exportExcel            = exportExcel;
window.exportCSV              = exportCSV;
window.generateDailyReport    = generateDailyReport;
window.generateStudentReport  = generateStudentReport;
