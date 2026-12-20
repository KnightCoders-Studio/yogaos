import { prisma } from '@yogaos/database';
import * as bcrypt from 'bcryptjs';

async function seed() {
  if(process.env.NODE_ENV==='production')throw new Error('Demo seeding is disabled in production');
  console.log('Seeding YogaOS demo workspace...');

  // Demo password for every seeded account. Local manual QA accounts created through the Academy
  // register page (yttc.trainee@example.test, yttc.trainee2@example.test) use the same password.
  const passwordHash = await bcrypt.hash('YogaOS@2026', 12);

  // 1. Demo Users
  const upsertUser = async (email: string, fullName: string, phone: string) => {
    const existing = await prisma.user.findUnique({ where: { email } });
    if (existing) return existing;

    const created = await prisma.user.create({
      data: {
        email,
        fullName,
        phone,
        isEmailVerified: true,
        credentials: {
          create: {
            type: 'PASSWORD',
            secretHash: passwordHash,
          },
        },
      },
    });
    return created;
  };

  const owner = await upsertUser('owner@pranayoga.in', 'Ananya Deshmukh', '+91 98450 11223');
  const instructor = await upsertUser('vikram@pranayoga.in', 'Acharya Vikram Joshi', '+91 98450 44556');
  const desk = await upsertUser('desk@pranayoga.in', 'Meera Nair', '+91 98450 77889');

  // 2. Demo Studio Organization
  let org = await prisma.organization.findUnique({ where: { slug: 'prana-yoga-shala' } });
  if (!org) {
    org = await prisma.organization.create({
      data: {
        name: 'Prana Yoga Shala',
        slug: 'prana-yoga-shala',
        legalEntityName: 'Prana Yoga Wellness Studio',
        currency: 'INR',
        timezone: 'Asia/Kolkata',
        isGstRegistered: false,
      },
    });
  }

  // 3. Organization Memberships
  const ensureMember = async (userId: string, role: 'OWNER' | 'MANAGER' | 'INSTRUCTOR' | 'RECEPTIONIST') => {
    await prisma.organizationMember.upsert({
      where: { tenantId_userId: { tenantId: org!.id, userId } },
      create: {
        tenantId: org!.id,
        userId,
        role,
        status: 'ACTIVE',
      },
      update: { status: 'ACTIVE', role },
    });
  };

  await ensureMember(owner.id, 'OWNER');
  await ensureMember(instructor.id, 'INSTRUCTOR');
  await ensureMember(desk.id, 'RECEPTIONIST');

  // 4. Instructor Profile
  await prisma.instructorProfile.upsert({
    where: { tenantId_userId: { tenantId: org.id, userId: instructor.id } },
    create: {
      tenantId: org.id,
      userId: instructor.id,
      displayName: 'Acharya Vikram Joshi',
      bio: 'Traditional Ashtanga & Hatha practitioner with 12+ years of guided shala teaching in Bengaluru.',
      certifications: ['Demo teacher credential — unverified'],
      teachingStyles: ['Hatha', 'Ashtanga Vinyasa', 'Pranayama'],
      isActive: true,
    },
    update: {},
  });

  // 5. Branches & Rooms
  let indiranagar = await prisma.branch.findUnique({
    where: { tenantId_slug: { tenantId: org.id, slug: 'indiranagar-shala' } },
  });
  if (!indiranagar) {
    indiranagar = await prisma.branch.create({
      data: {
        tenantId: org.id,
        name: 'Indiranagar Shala',
        slug: 'indiranagar-shala',
        streetAddress: '100 Feet Road, HAL 2nd Stage',
        city: 'Bengaluru',
        state: 'Karnataka',
        stateCode: '29',
        postalCode: '560038',
        phone: '+91 80 4123 4567',
        email: 'indiranagar@pranayoga.in',
      },
    });
  }

  let koramangala = await prisma.branch.findUnique({
    where: { tenantId_slug: { tenantId: org.id, slug: 'koramangala-studio' } },
  });
  if (!koramangala) {
    koramangala = await prisma.branch.create({
      data: {
        tenantId: org.id,
        name: 'Koramangala Studio',
        slug: 'koramangala-studio',
        streetAddress: '80 Feet Road, 4th Block',
        city: 'Bengaluru',
        state: 'Karnataka',
        stateCode: '29',
        postalCode: '560034',
        phone: '+91 80 4123 8910',
        email: 'koramangala@pranayoga.in',
      },
    });
  }

  let satsangHall = await prisma.room.findFirst({
    where: { tenantId: org.id, branchId: indiranagar.id, name: 'Satsang Hall' },
  });
  if (!satsangHall) {
    satsangHall = await prisma.room.create({
      data: {
        tenantId: org.id,
        branchId: indiranagar.id,
        name: 'Satsang Hall',
        description: 'Teakwood floor main practice hall with natural morning sunlight',
        maxMatCapacity: 25,
      },
    });
  }

  let suryaShala = await prisma.room.findFirst({
    where: { tenantId: org.id, branchId: koramangala.id, name: 'Surya Shala' },
  });
  if (!suryaShala) {
    suryaShala = await prisma.room.create({
      data: {
        tenantId: org.id,
        branchId: koramangala.id,
        name: 'Surya Shala',
        description: 'Quiet restorative & pranayama room',
        maxMatCapacity: 18,
      },
    });
  }

  // 6. Class Types
  const ensureClassType = async (
    name: string,
    category: string,
    level: 'ALL_LEVELS' | 'BEGINNER' | 'INTERMEDIATE' | 'ADVANCED',
    mins: number,
    cap: number
  ) => {
    const existing = await prisma.classType.findUnique({
      where: { tenantId_name: { tenantId: org!.id, name } },
    });
    if (existing) return existing;
    return prisma.classType.create({
      data: {
        tenantId: org!.id,
        name,
        category,
        level,
        defaultDurationMins: mins,
        defaultCapacity: cap,
        description: `${name} guided session`,
      },
    });
  };

  const hathaType = await ensureClassType('Morning Hatha Flow', 'Hatha', 'ALL_LEVELS', 60, 20);
  const ashtangaType = await ensureClassType('Ashtanga Primary', 'Ashtanga', 'INTERMEDIATE', 75, 18);
  await ensureClassType('Evening Yin & Pranayama', 'Restorative', 'BEGINNER', 60, 18);

  // 7. Students & Leads
  const ensureStudent = async (
    fullName: string,
    mobilePhone: string,
    email: string,
    branchId: string
  ) => {
    const existing = await prisma.student.findFirst({
      where: { tenantId: org!.id, mobilePhone },
    });
    if (existing) return existing;
    return prisma.student.create({
      data: {
        tenantId: org!.id,
        homeBranchId: branchId,
        fullName,
        mobilePhone,
        email,
        emergencyContactName: 'Family Contact',
        emergencyContactPhone: '+91 90000 00001',
        emergencyContactRelation: 'Family',
        status: 'ACTIVE',
      },
    });
  };

  const s1 = await ensureStudent('Priya Sharma', '+91 98111 22334', 'priya.sharma@example.in', indiranagar.id);
  const s2 = await ensureStudent('Rohan Kulkarni', '+91 98222 33445', 'rohan.k@example.in', indiranagar.id);
  await ensureStudent('Kavya Menon', '+91 98333 44556', 'kavya.m@example.in', koramangala.id);

  const existingLead = await prisma.lead.findFirst({
    where: { tenantId: org.id, phone: '+91 98999 00112' },
  });
  if (!existingLead) {
    await prisma.lead.create({
      data: {
        tenantId: org.id,
        branchId: indiranagar.id,
        fullName: 'Siddharth Rao',
        phone: '+91 98999 00112',
        email: 'siddharth.rao@example.in',
        source: 'INSTAGRAM',
        interestedProgram: 'Morning Hatha Flow',
        status: 'TRIAL_BOOKED',
        notes: 'Looking for beginner friendly morning batch.',
      },
    });
  }

  // 8. Sample Batch & Sessions for next 5 days
  let morningBatch = await prisma.classBatch.findFirst({
    where: { tenantId: org.id, name: 'Sunrise Hatha Batch' },
  });
  const today = new Date();
  if (!morningBatch) {
    morningBatch = await prisma.classBatch.create({
      data: {
        tenantId: org.id,
        classTypeId: hathaType.id,
        branchId: indiranagar.id,
        roomId: satsangHall.id,
        instructorId: instructor.id,
        name: 'Sunrise Hatha Batch',
        scheduleType: 'RECURRING_WEEKLY',
        status: 'ACTIVE',
        startDate: today,
        capacity: 20,
        sessionDurationMins: 60,
        daysOfWeek: [0, 1, 2, 3, 4, 5, 6],
        startTime: '07:00',
        endTime: '08:00',
      },
    });
  }

  let firstSession = await prisma.classSessionInstance.findFirst({
    where: { tenantId: org.id, batchId: morningBatch.id },
    orderBy: { startTimestamp: 'asc' },
  });

  if (!firstSession) {
    for (let dayOffset = 0; dayOffset < 5; dayOffset++) {
      const baseDate = new Date(today.getTime() + dayOffset * 24 * 60 * 60 * 1000);
      const startTs = new Date(baseDate);
      startTs.setHours(19, 0, 0, 0); // Evening 7 PM IST demo session
      const endTs = new Date(startTs.getTime() + 60 * 60 * 1000);
      const sessionDate = new Date(Date.UTC(baseDate.getUTCFullYear(), baseDate.getUTCMonth(), baseDate.getUTCDate()));

      const createdSession = await prisma.classSessionInstance.create({
        data: {
          tenantId: org.id,
          batchId: morningBatch.id,
          classTypeId: dayOffset % 2 === 0 ? hathaType.id : ashtangaType.id,
          branchId: indiranagar.id,
          roomId: satsangHall.id,
          instructorId: instructor.id,
          sessionDate,
          startTimestamp: startTs,
          endTimestamp: endTs,
          capacity: 20,
          status: 'SCHEDULED',
        },
      });
      if (!firstSession) firstSession = createdSession;
    }
  }

  // 9. Sample Bookings on first upcoming session (great for Roster & Kiosk test!)
  if (firstSession) {
    for (const student of [s1, s2]) {
      const exists = await prisma.booking.findUnique({
        where: {
          tenantId_sessionInstanceId_studentId: {
            tenantId: org.id,
            sessionInstanceId: firstSession.id,
            studentId: student.id,
          },
        },
      });
      if (!exists) {
        await prisma.booking.create({
          data: {
            tenantId: org.id,
            sessionInstanceId: firstSession.id,
            studentId: student.id,
            status: 'BOOKED',
            source: 'FRONT_DESK',
          },
        });
      }
    }
  }

  // Institute extension: illustrative demo records, not accreditation claims.
  const academyCategory = await prisma.instituteCourseCategory.upsert({where:{tenantId_name:{tenantId:org.id,name:'Yoga teacher training'}},create:{tenantId:org.id,name:'Yoga teacher training',description:'Demo teacher training curricula'},update:{}});
  const generalCategory = await prisma.instituteCourseCategory.upsert({where:{tenantId_name:{tenantId:org.id,name:'Yoga practice & wellness'}},create:{tenantId:org.id,name:'Yoga practice & wellness'},update:{}});
  const teacher = await prisma.instructorProfile.findUnique({where:{tenantId_userId:{tenantId:org.id,userId:instructor.id}}});
  const catalog = [50,100,200,300,500].map(hours=>({name:`${hours} Hours Yoga Teacher Training`,hours,kind:'YTTC',categoryId:academyCategory.id})).concat(['Hatha Yoga','Ashtanga Yoga','Vinyasa Yoga','Yin Yoga','Kundalini Yoga','Prenatal Yoga','Kids Yoga','Therapeutic Yoga','Meditation','Pranayama','Advanced Yoga Training'].map(name=>({name,hours:24,kind:'GENERAL',categoryId:generalCategory.id})));
  for(const course of catalog){
    if(!await prisma.instituteCourse.findFirst({where:{tenantId:org.id,name:course.name}})){
      await prisma.instituteCourse.create({data:{tenantId:org.id,...course,durationDays:Math.ceil(course.hours/5),feeMinor:course.kind==='YTTC'?course.hours*10000:250000,capacity:25,instructorId:teacher?.id??null,syllabus:'Demo syllabus: foundations, alignment, safe practice, breathwork and reflection. Replace with your approved curriculum.',requiredAttendance:85,passPercent:70,status:'DRAFT'}});
    }
  }
  const product=await prisma.instituteProduct.upsert({where:{tenantId_sku:{tenantId:org.id,sku:'DEMO-MAT-001'}},create:{tenantId:org.id,sku:'DEMO-MAT-001',name:'Demo yoga mat',category:'MATS',priceMinor:85000,reorderLevel:5,status:'ACTIVE'},update:{}});
  if(!await prisma.instituteStockMovement.count({where:{tenantId:org.id,productId:product.id}}))await prisma.instituteStockMovement.create({data:{tenantId:org.id,productId:product.id,kind:'IN',quantity:20,reason:'Demo opening stock'}});
  await prisma.institutePage.upsert({where:{tenantId_slug:{tenantId:org.id,slug:'home'}},create:{tenantId:org.id,slug:'home',title:'Welcome to Prana Yoga Shala',content:'Sample institute website. Update content and publish when ready.',status:'DRAFT'},update:{}});

  console.log('YogaOS Demo Seed Complete!');
  console.log('--------------------------------------------------');
  console.log('Studio Slug : prana-yoga-shala');
  console.log('Public Book : http://localhost:3000/book/prana-yoga-shala');
  console.log('Owner Login : owner@pranayoga.in / YogaOS@2026');
  console.log('Teacher     : vikram@pranayoga.in / YogaOS@2026');
  console.log('Front Desk  : desk@pranayoga.in / YogaOS@2026');
  console.log('--------------------------------------------------');
}

seed()
  .catch((err) => {
    console.error('Seed failed:', err);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
