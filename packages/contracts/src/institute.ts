export type InstituteField = { key: string; label: string; type: string; required: boolean; ref?: string; options?: string[]; min?: number; max?: number };
export type InstituteResource = { model: string; label: string; permission: string; fields: InstituteField[]; unique: string[]; immutable: string[]; createOnly: boolean };
export const instituteResources: Record<string, InstituteResource> = {
  "categories": {
    "model": "InstituteCourseCategory",
    "label": "Course categories",
    "permission": "institute:academics_manage",
    "fields": [
      {
        "key": "name",
        "label": "Category",
        "type": "text",
        "required": true
      },
      {
        "key": "description",
        "label": "Description",
        "type": "textarea",
        "required": false
      }
    ],
    "unique": [
      "name"
    ],
    "immutable": [],
    "createOnly": false
  },
  "courses": {
    "model": "InstituteCourse",
    "label": "Courses & YTTC",
    "permission": "institute:academics_manage",
    "fields": [
      {
        "key": "name",
        "label": "Course name",
        "type": "text",
        "required": true
      },
      {
        "key": "categoryId",
        "label": "Category",
        "type": "ref",
        "required": true,
        "ref": "categories"
      },
      {
        "key": "kind",
        "label": "Course type",
        "type": "select",
        "required": true,
        "options": [
          "GENERAL",
          "YTTC"
        ]
      },
      {
        "key": "hours",
        "label": "Training hours",
        "type": "int",
        "required": true,
        "min": 1,
        "max": 5000
      },
      {
        "key": "durationDays",
        "label": "Duration (days)",
        "type": "int",
        "required": true,
        "min": 1,
        "max": 3650
      },
      {
        "key": "feeMinor",
        "label": "Fee (minor currency units)",
        "type": "int",
        "required": true,
        "min": 0,
        "max": 100000000
      },
      {
        "key": "capacity",
        "label": "Capacity",
        "type": "int",
        "required": true,
        "min": 1,
        "max": 100000
      },
      {
        "key": "instructorId",
        "label": "Instructor",
        "type": "ref",
        "required": false,
        "ref": "instructors"
      },
      {
        "key": "syllabus",
        "label": "Syllabus",
        "type": "textarea",
        "required": true
      },
      {
        "key": "materialUrl",
        "label": "Study material URL",
        "type": "url",
        "required": false
      },
      {
        "key": "imageUrl",
        "label": "Image URL",
        "type": "url",
        "required": false
      },
      {
        "key": "requiredAttendance",
        "label": "Required attendance %",
        "type": "int",
        "required": true,
        "min": 0,
        "max": 100
      },
      {
        "key": "passPercent",
        "label": "Minimum exam %",
        "type": "int",
        "required": true,
        "min": 0,
        "max": 100
      },
      {
        "key": "status",
        "label": "Admission status",
        "type": "select",
        "required": true,
        "options": [
          "DRAFT",
          "OPEN",
          "CLOSED",
          "COMPLETED"
        ]
      }
    ],
    "unique": [],
    "immutable": [
      "kind",
      "hours",
      "requiredAttendance",
      "passPercent"
    ],
    "createOnly": false
  },
  "enrollments": {
    "model": "InstituteEnrollment",
    "label": "Admissions & progress",
    "permission": "institute:admissions_manage",
    "fields": [
      {
        "key": "courseId",
        "label": "Course",
        "type": "ref",
        "required": true,
        "ref": "courses"
      },
      {
        "key": "studentId",
        "label": "Student",
        "type": "ref",
        "required": true,
        "ref": "students"
      },
      {
        "key": "batchId",
        "label": "Class batch",
        "type": "ref",
        "required": false,
        "ref": "batches"
      },
      {
        "key": "invoiceId",
        "label": "Linked billing invoice (optional)",
        "type": "ref",
        "required": false,
        "ref": "invoices"
      },
      {
        "key": "trainingMinutes",
        "label": "Verified training minutes",
        "type": "int",
        "required": true,
        "min": 0,
        "max": 300000
      },
      {
        "key": "attendancePercent",
        "label": "Verified attendance %",
        "type": "int",
        "required": true,
        "min": 0,
        "max": 100
      },
      {
        "key": "status",
        "label": "Enrollment status",
        "type": "select",
        "required": true,
        "options": [
          "ACTIVE",
          "COMPLETED",
          "WITHDRAWN"
        ]
      }
    ],
    "unique": [
      "courseId",
      "studentId"
    ],
    "immutable": [
      "courseId",
      "studentId"
    ],
    "createOnly": false
  },
  "assignments": {
    "model": "InstituteAssignment",
    "label": "Assignments",
    "permission": "institute:academics_manage",
    "fields": [
      {
        "key": "courseId",
        "label": "Course",
        "type": "ref",
        "required": true,
        "ref": "courses"
      },
      {
        "key": "title",
        "label": "Title",
        "type": "text",
        "required": true
      },
      {
        "key": "instructions",
        "label": "Instructions",
        "type": "textarea",
        "required": true
      },
      {
        "key": "dueDate",
        "label": "Due date",
        "type": "date",
        "required": true
      }
    ],
    "unique": [],
    "immutable": [
      "courseId"
    ],
    "createOnly": false
  },
  "submissions": {
    "model": "InstituteSubmission",
    "label": "Assignment submissions",
    "permission": "institute:academics_manage",
    "fields": [
      {
        "key": "assignmentId",
        "label": "Assignment",
        "type": "ref",
        "required": true,
        "ref": "assignments"
      },
      {
        "key": "enrollmentId",
        "label": "Enrollment",
        "type": "ref",
        "required": true,
        "ref": "enrollments"
      },
      {
        "key": "answer",
        "label": "Submission",
        "type": "textarea",
        "required": true
      },
      {
        "key": "score",
        "label": "Score %",
        "type": "int",
        "required": true,
        "min": 0,
        "max": 100
      },
      {
        "key": "status",
        "label": "Review status",
        "type": "select",
        "required": true,
        "options": [
          "SUBMITTED",
          "PASSED",
          "NEEDS_REVISION"
        ]
      }
    ],
    "unique": [
      "assignmentId",
      "enrollmentId"
    ],
    "immutable": [
      "assignmentId",
      "enrollmentId"
    ],
    "createOnly": false
  },
  "exams": {
    "model": "InstituteExam",
    "label": "Theory & practical exams",
    "permission": "institute:academics_manage",
    "fields": [
      {
        "key": "courseId",
        "label": "Course",
        "type": "ref",
        "required": true,
        "ref": "courses"
      },
      {
        "key": "title",
        "label": "Exam name",
        "type": "text",
        "required": true
      },
      {
        "key": "kind",
        "label": "Exam type",
        "type": "select",
        "required": true,
        "options": [
          "THEORY",
          "PRACTICAL"
        ]
      },
      {
        "key": "examDate",
        "label": "Exam date",
        "type": "date",
        "required": true
      }
    ],
    "unique": [],
    "immutable": [
      "courseId"
    ],
    "createOnly": false
  },
  "results": {
    "model": "InstituteResult",
    "label": "Examination results",
    "permission": "institute:academics_manage",
    "fields": [
      {
        "key": "examId",
        "label": "Exam",
        "type": "ref",
        "required": true,
        "ref": "exams"
      },
      {
        "key": "enrollmentId",
        "label": "Enrollment",
        "type": "ref",
        "required": true,
        "ref": "enrollments"
      },
      {
        "key": "score",
        "label": "Score %",
        "type": "int",
        "required": true,
        "min": 0,
        "max": 100
      },
      {
        "key": "remarks",
        "label": "Remarks",
        "type": "textarea",
        "required": false
      }
    ],
    "unique": [
      "examId",
      "enrollmentId"
    ],
    "immutable": [
      "examId",
      "enrollmentId"
    ],
    "createOnly": false
  },
  "practice": {
    "model": "InstitutePractice",
    "label": "Teaching practice",
    "permission": "institute:academics_manage",
    "fields": [
      {
        "key": "enrollmentId",
        "label": "Enrollment",
        "type": "ref",
        "required": true,
        "ref": "enrollments"
      },
      {
        "key": "practiceDate",
        "label": "Practice date",
        "type": "date",
        "required": true
      },
      {
        "key": "minutes",
        "label": "Practice minutes",
        "type": "int",
        "required": true,
        "min": 1,
        "max": 1440
      },
      {
        "key": "notes",
        "label": "Supervisor notes",
        "type": "textarea",
        "required": true
      },
      {
        "key": "status",
        "label": "Review status",
        "type": "select",
        "required": true,
        "options": [
          "PENDING",
          "APPROVED",
          "REJECTED"
        ]
      }
    ],
    "unique": [],
    "immutable": [
      "enrollmentId"
    ],
    "createOnly": false
  },
  "certificates": {
    "model": "InstituteCertificate",
    "label": "Certificates",
    "permission": "institute:certificates_issue",
    "fields": [
      {
        "key": "enrollmentId",
        "label": "Completed enrollment",
        "type": "ref",
        "required": true,
        "ref": "enrollments"
      },
      {
        "key": "signatureName",
        "label": "Authorized instructor name",
        "type": "text",
        "required": true
      },
      {
        "key": "completionDate",
        "label": "Completion date",
        "type": "date",
        "required": true
      }
    ],
    "unique": [
      "enrollmentId"
    ],
    "immutable": [],
    "createOnly": true
  },
  "programs": {
    "model": "InstituteProgram",
    "label": "Retreats, workshops & events",
    "permission": "institute:programs_manage",
    "fields": [
      {
        "key": "name",
        "label": "Program name",
        "type": "text",
        "required": true
      },
      {
        "key": "kind",
        "label": "Type",
        "type": "select",
        "required": true,
        "options": [
          "RETREAT",
          "WORKSHOP",
          "EVENT",
          "CORPORATE",
          "CAMP"
        ]
      },
      {
        "key": "location",
        "label": "Location",
        "type": "text",
        "required": true
      },
      {
        "key": "startDate",
        "label": "Start date",
        "type": "date",
        "required": true
      },
      {
        "key": "endDate",
        "label": "End date",
        "type": "date",
        "required": true
      },
      {
        "key": "instructorId",
        "label": "Instructor",
        "type": "ref",
        "required": false,
        "ref": "instructors"
      },
      {
        "key": "schedule",
        "label": "Schedule",
        "type": "textarea",
        "required": true
      },
      {
        "key": "accommodation",
        "label": "Accommodation",
        "type": "textarea",
        "required": false
      },
      {
        "key": "mealPlan",
        "label": "Meal plan",
        "type": "textarea",
        "required": false
      },
      {
        "key": "imageUrl",
        "label": "Gallery image URL",
        "type": "url",
        "required": false
      },
      {
        "key": "capacity",
        "label": "Capacity",
        "type": "int",
        "required": true,
        "min": 1,
        "max": 100000
      },
      {
        "key": "feeMinor",
        "label": "Fee (minor currency units)",
        "type": "int",
        "required": true,
        "min": 0,
        "max": 100000000
      },
      {
        "key": "status",
        "label": "Booking status",
        "type": "select",
        "required": true,
        "options": [
          "DRAFT",
          "OPEN",
          "CLOSED",
          "COMPLETED"
        ]
      }
    ],
    "unique": [],
    "immutable": [
      "kind"
    ],
    "createOnly": false
  },
  "programBookings": {
    "model": "InstituteProgramBooking",
    "label": "Program bookings",
    "permission": "institute:admissions_manage",
    "fields": [
      {
        "key": "programId",
        "label": "Program",
        "type": "ref",
        "required": true,
        "ref": "programs"
      },
      {
        "key": "studentId",
        "label": "Participant",
        "type": "ref",
        "required": true,
        "ref": "students"
      },
      {
        "key": "invoiceId",
        "label": "Linked billing invoice (optional)",
        "type": "ref",
        "required": false,
        "ref": "invoices"
      },
      {
        "key": "status",
        "label": "Booking status",
        "type": "select",
        "required": true,
        "options": [
          "CONFIRMED",
          "CANCELLED",
          "ATTENDED"
        ]
      }
    ],
    "unique": [
      "programId",
      "studentId"
    ],
    "immutable": [
      "programId",
      "studentId"
    ],
    "createOnly": false
  },
  "products": {
    "model": "InstituteProduct",
    "label": "Yoga store products",
    "permission": "institute:store_manage",
    "fields": [
      {
        "key": "name",
        "label": "Product name",
        "type": "text",
        "required": true
      },
      {
        "key": "category",
        "label": "Category",
        "type": "text",
        "required": true
      },
      {
        "key": "priceMinor",
        "label": "Price (minor currency units)",
        "type": "int",
        "required": true,
        "min": 0,
        "max": 100000000
      },
      {
        "key": "reorderLevel",
        "label": "Low stock threshold",
        "type": "int",
        "required": true,
        "min": 0,
        "max": 100000000
      },
      {
        "key": "status",
        "label": "Status",
        "type": "select",
        "required": true,
        "options": [
          "ACTIVE",
          "INACTIVE"
        ]
      },
      { "key": "description", "label": "Description", "type": "textarea", "required": false },
      { "key": "imageUrl", "label": "Photo", "type": "text", "required": false },
      { "key": "usage", "label": "Used for", "type": "select", "required": false, "options": ["SALE", "INTERNAL", "BOTH"] },
      { "key": "keepForStudio", "label": "Units kept for YTTC / studio", "type": "int", "required": false, "min": 0, "max": 100000 },
      { "key": "sku", "label": "SKU", "type": "text", "required": false },
      { "key": "costMinor", "label": "Cost price", "type": "int", "required": false, "min": 0, "max": 100000000 },
      { "key": "unit", "label": "Unit", "type": "text", "required": false },
      { "key": "supplier", "label": "Supplier", "type": "text", "required": false },
      { "key": "barcode", "label": "Barcode", "type": "text", "required": false }
    ],
    "unique": [
      "sku"
    ],
    "immutable": [],
    "createOnly": false
  },
  "stock": {
    "model": "InstituteStockMovement",
    "label": "Inventory movements",
    "permission": "institute:store_manage",
    "fields": [
      {
        "key": "productId",
        "label": "Product",
        "type": "ref",
        "required": true,
        "ref": "products"
      },
      {
        "key": "kind",
        "label": "Movement",
        "type": "select",
        "required": true,
        "options": [
          "IN",
          "OUT"
        ]
      },
      {
        "key": "quantity",
        "label": "Quantity",
        "type": "int",
        "required": true,
        "min": 1,
        "max": 100000
      },
      {
        "key": "reason",
        "label": "Reason",
        "type": "text",
        "required": true
      }
    ],
    "unique": [],
    "immutable": [],
    "createOnly": true
  },
  "orders": {
    "model": "InstituteStoreOrder",
    "label": "Store sales",
    "permission": "billing:record_payment",
    "fields": [
      {
        "key": "productId",
        "label": "Product",
        "type": "ref",
        "required": true,
        "ref": "products"
      },
      {
        "key": "studentId",
        "label": "Customer (optional)",
        "type": "ref",
        "required": false,
        "ref": "students"
      },
      {
        "key": "quantity",
        "label": "Quantity",
        "type": "int",
        "required": true,
        "min": 1,
        "max": 100000
      },
      {
        "key": "paymentMode",
        "label": "Recorded payment mode",
        "type": "select",
        "required": true,
        "options": [
          "CASH",
          "UPI",
          "BANK_TRANSFER",
          "CARD"
        ]
      },
      {
        "key": "reference",
        "label": "Payment reference (optional)",
        "type": "text",
        "required": false
      }
    ],
    "unique": [],
    "immutable": [],
    "createOnly": true
  },
  "expenses": {
    "model": "InstituteExpense",
    "label": "Operating expenses",
    "permission": "institute:expenses_manage",
    "fields": [
      {
        "key": "title",
        "label": "Expense description",
        "type": "text",
        "required": true
      },
      {
        "key": "category",
        "label": "Category",
        "type": "select",
        "required": true,
        "options": [
          "RENT",
          "UTILITIES",
          "MAINTENANCE",
          "MARKETING",
          "SUPPLIES",
          "SOFTWARE",
          "TRAVEL",
          "PROFESSIONAL_FEES",
          "TAXES_LICENCES",
          "OTHER"
        ]
      },
      {
        "key": "amountMinor",
        "label": "Amount (₹)",
        "type": "int",
        "required": true,
        "min": 1,
        "max": 100000000
      },
      {
        "key": "expenseDate",
        "label": "Expense date",
        "type": "date",
        "required": true
      },
      {
        "key": "reference",
        "label": "Bill / receipt number",
        "type": "text",
        "required": false
      }
    ],
    "unique": [],
    "immutable": [],
    "createOnly": true
  },
  "staffSalaries": {
    "model": "InstituteStaffSalary",
    "label": "Staff salary records",
    "permission": "payroll:manage",
    "fields": [
      {
        "key": "staffName",
        "label": "Staff name",
        "type": "text",
        "required": true
      },
      {
        "key": "period",
        "label": "Salary month",
        "type": "month",
        "required": true
      },
      {
        "key": "amountMinor",
        "label": "Net salary (₹)",
        "type": "int",
        "required": true,
        "min": 1,
        "max": 100000000
      },
      {
        "key": "status",
        "label": "Status",
        "type": "select",
        "required": true,
        "options": [
          "PENDING",
          "PAID"
        ]
      },
      {
        "key": "reference",
        "label": "Payment reference",
        "type": "text",
        "required": false
      }
    ],
    "unique": [
      "staffName",
      "period"
    ],
    "immutable": [
      "staffName",
      "period",
      "amountMinor"
    ],
    "createOnly": false
  },
  "feedback": {
    "model": "InstituteFeedback",
    "label": "Student feedback",
    "permission": "institute:feedback_manage",
    "fields": [
      {
        "key": "studentId",
        "label": "Student",
        "type": "ref",
        "required": true,
        "ref": "students"
      },
      {
        "key": "subject",
        "label": "Subject",
        "type": "text",
        "required": true
      },
      {
        "key": "rating",
        "label": "Rating",
        "type": "int",
        "required": true,
        "min": 1,
        "max": 5
      },
      {
        "key": "message",
        "label": "Feedback",
        "type": "textarea",
        "required": true
      }
    ],
    "unique": [],
    "immutable": [
      "studentId"
    ],
    "createOnly": false
  },
  "pages": {
    "model": "InstitutePage",
    "label": "Public website CMS",
    "permission": "institute:content_manage",
    "fields": [
      {
        "key": "slug",
        "label": "Page",
        "type": "select",
        "required": true,
        "options": [
          "home",
          "about",
          "teachers",
          "gallery",
          "testimonials",
          "blog",
          "contact",
          "faq",
          "admission"
        ]
      },
      {
        "key": "title",
        "label": "Page title",
        "type": "text",
        "required": true
      },
      {
        "key": "content",
        "label": "Page content",
        "type": "textarea",
        "required": true
      },
      {
        "key": "imageUrl",
        "label": "Banner URL",
        "type": "url",
        "required": false
      },
      {
        "key": "status",
        "label": "Publishing",
        "type": "select",
        "required": true,
        "options": [
          "DRAFT",
          "PUBLISHED"
        ]
      }
    ],
    "unique": [
      "slug"
    ],
    "immutable": [
      "slug"
    ],
    "createOnly": false
  }
};
