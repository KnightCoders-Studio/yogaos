import { Module } from '@nestjs/common';
import { PracticeActivitiesController } from './practice-activities.controller.js';
import { PracticeActivitiesService } from './practice-activities.service.js';
@Module({controllers:[PracticeActivitiesController],providers:[PracticeActivitiesService]})
export class PracticeActivitiesModule{}
