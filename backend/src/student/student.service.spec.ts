import { Test, TestingModule } from '@nestjs/testing';
import { StudentService } from './student.service.js';
import { DatabaseService } from '../database/database.service.js';

describe('StudentService', () => {
  let service: StudentService;

  beforeEach(async () => {
    const module: TestingModule = await Test.createTestingModule({
      providers: [
        StudentService,
        { provide: DatabaseService, useValue: { query: async () => ({ rows: [] }), withUserContext: async () => ({ rows: [] }) } },
      ],
    }).compile();

    service = module.get<StudentService>(StudentService);
  });

  it('should be defined', () => {
    expect(service).toBeDefined();
  });
});
