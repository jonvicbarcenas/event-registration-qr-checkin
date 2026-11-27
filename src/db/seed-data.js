import * as events from '../repositories/events.js';
import * as regs from '../repositories/registrations.js';
import * as staff from '../repositories/staff.js';
import { SETUP_LOCK } from './index.js';
import { hashPassword } from '../services/auth.js';
import { newTicketCode } from '../lib/codes.js';
import { addDays, fromManila, manilaDate } from '../lib/time.js';

const PEOPLE = [
  'Maria Santos', 'Jose Ramirez', 'Angela Uy', 'Mark Villanueva', 'Kristine Lim', 'Paolo Mendoza',
  'Jasmine Cabrera', 'Renz Alcantara', 'Bea Gonzales', 'Carlo Tan', 'Denise Ocampo', 'Ivan Cortes',
];

/** Loads demo data into an empty database. Returns false if it already had data. */
export async function seed(db, passwords, now = new Date()) {
  if (await staff.count(db)) return false;
  const today = manilaDate(now);
  const [organizerHash, doorHash] = await Promise.all([
    hashPassword(passwords.organizerPassword),
    hashPassword(passwords.doorPassword),
  ]);

  return db.tx(async (q) => {
    await q.query(SETUP_LOCK);
    if (await staff.count(q)) return false;
    await staff.insert(q, { name: 'Demo Organizer', username: 'organizer', passwordHash: organizerHash, role: 'organizer' });
    await staff.insert(q, { name: 'Demo Door Staff', username: 'door', passwordHash: doorHash, role: 'door' });

    const make = (title, codePrefix, date, start, end, capacity, venue, description, status = 'published') =>
      events.insert(q, {
        title, codePrefix, venue, description, capacity, status, isDemo: true,
        startsAt: fromManila(date, start),
        endsAt: fromManila(date, end),
      });

    let person = 0;
    const attend = async (event, count, status = 'confirmed') => {
      for (let i = 0; i < count; i++, person++) {
        const name = PEOPLE[person % PEOPLE.length];
        await regs.insert(q, {
          eventId: event.id,
          fullName: name,
          email: `${name.toLowerCase().replace(/\s+/g, '.')}${person}@example.com`,
          mobile: `0917000${String(1000 + person)}`,
          ticketCode: newTicketCode(event.code_prefix),
          status,
        });
      }
    };

    const meetup = await make(
      'Cebu Dev Meetup 2026', 'CDM', today, '08:00', '23:59', 30, 'Ayala Center Cebu, Function Room 2',
      'Short talks from Cebu developers on what they shipped this year, then open networking. Bring a laptop if you want to show your project.',
    );
    await attend(meetup, 12);

    const workshop = await make(
      'Intro to PostgreSQL Workshop', 'IPW', today, '09:00', '23:59', 3, 'IT Park, Lahug, Cebu City',
      'A hands-on session on tables, indexes and transactions. Seats are few so everyone gets help.',
    );
    await attend(workshop, 3);
    await attend(workshop, 2, 'waitlisted');

    await make(
      'Mobile UI Clinic', 'MUC', addDays(today, 14), '13:00', '17:00', 25, 'University of San Carlos, Talamban Campus',
      'Bring a screen you are stuck on. We review layouts together and fix them on the spot.',
    );

    await make(
      'Git Basics Night', 'GBN', addDays(today, -10), '18:00', '20:00', 20, 'Cebu City Public Library',
      'Branches, merges and how to get out of trouble.',
    );

    await make(
      'Year-end Planning', 'YEP', addDays(today, 21), '10:00', '12:00', 15, 'To be confirmed',
      'Internal planning. Not yet published.', 'draft',
    );
    return true;
  });
}
